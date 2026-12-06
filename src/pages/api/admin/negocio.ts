import type { APIRoute } from 'astro';
import { getSql, ensureConfirmacion, ensureGestion, ensureCompras, ensurePacientes, ensureNewsletter } from '../../../lib/db';
import { isAdmin } from '../../../lib/admin';
import { ensureCursos } from '../../../lib/cursos';
import { leerPrecios, precioModalidad } from '../../../lib/precios-vigentes';

export const prerender = false;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/**
 * GET /api/admin/negocio?meses=6  →  /admin → Cobros → Resumen
 *
 * Cómo viene el negocio, mes por mes, y de dónde sale la plata. Es un ESTIMADO
 * (el panel anota la seña y el total acordado, no cada cobro en el consultorio):
 *
 *  - Turnos atendidos (confirmados, con fecha pasada): valen el total acordado;
 *    si Ceci no lo cargó, el precio de lista de la modalidad; si tampoco hay, la
 *    seña que entró. Las sesiones de un paquete o de un tratamiento ya pago no
 *    suman (la plata entró con la compra).
 *  - Compras online (Club, paquetes, tratamiento completo): lo que se cobró, en
 *    el mes en que se pagó.
 *  - Cursos: inscripciones pagas, en el mes en que se pagaron.
 *
 * Canales: 'consultorio' y 'online' necesitan a Ceci atendiendo; 'planes'
 * (Club y paquetes) se cobra por adelantado; 'cursos' entra sin agenda.
 * Los montos en dólares van aparte (usd): no se convierten.
 */
type Canal = 'consultorio' | 'online' | 'planes' | 'cursos';
const CANALES: Canal[] = ['consultorio', 'online', 'planes', 'cursos'];
const EN_VIVO_ONLINE = new Set(['virtual', 'skincare-inteligente']);

export const GET: APIRoute = async ({ url, cookies }) => {
  if (!isAdmin(cookies)) return json({ ok: false, error: 'No autorizado' }, 401);
  const meses = Math.max(3, Math.min(12, Number(url.searchParams.get('meses')) || 6));
  try {
    const sql = getSql();
    await ensureConfirmacion(sql);
    await ensureGestion(sql);
    await ensureCompras(sql);
    await ensurePacientes(sql);

    const hoy = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10); // Uruguay
    const [anio, mes] = hoy.split('-').map(Number);
    const claves: string[] = [];
    for (let i = meses - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(anio, mes - 1 - i, 1));
      claves.push(d.toISOString().slice(0, 7));
    }
    const desde = claves[0] + '-01';
    const vacio = () => ({ consultorio: 0, online: 0, planes: 0, cursos: 0, usd: 0, turnos: 0, sinMonto: 0, nuevas: 0, vuelven: 0, cursosVendidos: 0, suscriptas: 0 });
    const porMes: Record<string, ReturnType<typeof vacio>> = Object.fromEntries(claves.map((k) => [k, vacio()]));

    // --- Turnos atendidos (sin las compras online, que van aparte) ---
    const precios = await leerPrecios();
    const turnos = (await sql`
      select to_char(fecha, 'YYYY-MM') as mes, modalidad,
             coalesce(forma_pago = 'paquete', false) or reserva_grupo is not null as prepago,
             count(*)::int as n,
             coalesce(sum(total_acordado), 0)::float as acordado,
             count(*) filter (where total_acordado is null)::int as sin_total,
             coalesce(sum(sena_pagada) filter (where total_acordado is null), 0)::float as senas,
             count(*) filter (where total_acordado is null and coalesce(sena_pagada, 0) = 0)::int as sin_nada
        from reservas
       where estado = 'confirmada' and fecha is not null and producto is null
         and fecha >= ${desde}::date and fecha <= ${hoy}::date
       group by 1, 2, 3
    `) as any[];
    for (const t of turnos) {
      const m = porMes[t.mes];
      if (!m) continue;
      m.turnos += t.n;
      if (t.prepago) continue;
      const lista = precioModalidad(precios, t.modalidad);
      // Sin total, sin precio de lista (ej. las que Ceci carga a mano) y sin seña: valen $0
      // en el estimado. Se cuentan para avisarle en el panel.
      if (lista == null) m.sinMonto += t.sin_nada;
      const monto = t.acordado + (lista != null ? lista * t.sin_total : t.senas);
      m[EN_VIVO_ONLINE.has(t.modalidad) ? 'online' : 'consultorio'] += monto;
    }

    // --- Compras online pagas (Club, paquetes, tratamiento completo) ---
    const compras = (await sql`
      select to_char(coalesce(pagado_at, created_at) at time zone 'America/Montevideo', 'YYYY-MM') as mes, producto,
             coalesce(mp_moneda, moneda, 'UYU') as moneda,
             coalesce(sum(coalesce(case when mp_moneda is not null then mp_monto end, monto_cobrado, monto_esperado)), 0)::float as monto,
             count(*)::int as n
        from reservas
       where producto is not null and estado = 'confirmada' and pagado is true
         and coalesce(pagado_at, created_at) >= ${desde}::date
       group by 1, 2, 3
    `) as any[];
    for (const c of compras) {
      const m = porMes[c.mes];
      if (!m) continue;
      if (c.moneda === 'USD') { m.usd += c.monto; continue; }
      // Un tratamiento pago por adelantado ('sesion:…') se atiende en camilla: es consultorio.
      m[String(c.producto).startsWith('sesion:') ? 'consultorio' : 'planes'] += c.monto;
    }

    // --- Cursos ---
    let cursosOk = true;
    try {
      await ensureCursos(sql);
      const cursos = (await sql`
        select to_char(coalesce(pagado_at, created_at) at time zone 'America/Montevideo', 'YYYY-MM') as mes,
               coalesce(sum(coalesce(mp_monto, monto_esperado)), 0)::float as monto, count(*)::int as n
          from inscripciones_cursos
         where estado = 'pagada' and coalesce(pagado_at, created_at) >= ${desde}::date
         group by 1
      `) as any[];
      for (const c of cursos) {
        const m = porMes[c.mes];
        if (!m) continue;
        m.cursos += c.monto;
        m.cursosVendidos += c.n;
      }
    } catch { cursosOk = false; }

    // --- Pacientes: nuevas (su primera consulta fue ese mes) y que volvieron ---
    const pacientes = (await sql`
      with primeras as (
        select paciente_id, min(fecha) as primera from reservas
         where estado = 'confirmada' and fecha is not null and fecha <= ${hoy}::date and paciente_id is not null
         group by 1
      )
      select to_char(r.fecha, 'YYYY-MM') as mes,
             count(distinct r.paciente_id) filter (where to_char(p.primera, 'YYYY-MM') = to_char(r.fecha, 'YYYY-MM'))::int as nuevas,
             count(distinct r.paciente_id) filter (where to_char(p.primera, 'YYYY-MM') < to_char(r.fecha, 'YYYY-MM'))::int as vuelven
        from reservas r join primeras p on p.paciente_id = r.paciente_id
       where r.estado = 'confirmada' and r.fecha >= ${desde}::date and r.fecha <= ${hoy}::date
       group by 1
    `) as any[];
    for (const p of pacientes) {
      const m = porMes[p.mes];
      if (m) { m.nuevas = p.nuevas; m.vuelven = p.vuelven; }
    }

    // --- Newsletter: altas del mes y total de suscriptas hoy ---
    let suscriptasTotal = 0;
    try {
      await ensureNewsletter(sql);
      const altas = (await sql`
        select to_char(created_at at time zone 'America/Montevideo', 'YYYY-MM') as mes, count(*)::int as n
          from newsletter_suscriptores where estado = 'confirmado' and created_at >= ${desde}::date group by 1
      `) as any[];
      for (const a of altas) if (porMes[a.mes]) porMes[a.mes].suscriptas = a.n;
      suscriptasTotal = ((await sql`select count(*)::int as n from newsletter_suscriptores where estado = 'confirmado'`) as any[])[0]?.n ?? 0;
    } catch { /* sin newsletter: queda en 0 */ }

    // --- Lo que viene: turnos ya agendados en los próximos 30 días ---
    const prox = (await sql`
      select count(*)::int as n from reservas
       where estado = 'confirmada' and fecha > ${hoy}::date and fecha <= ${hoy}::date + 30
    `) as any[];

    const mesesOut = claves.map((k) => {
      const m = porMes[k];
      const total = CANALES.reduce((s, c) => s + m[c], 0);
      return { mes: k, ...m, total, enCurso: k === claves[claves.length - 1] };
    });
    return json({ ok: true, hoy, meses: mesesOut, proximos30: prox[0]?.n ?? 0, suscriptasTotal, cursosOk });
  } catch (e) {
    console.error('GET /api/admin/negocio:', e instanceof Error ? e.message : e);
    return json({ ok: false, error: 'No se pudo armar el resumen.' }, 500);
  }
};
