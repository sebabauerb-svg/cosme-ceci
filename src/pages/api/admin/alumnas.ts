import type { APIRoute } from 'astro';
import { isAdmin } from '../../../lib/admin';
import { getSql } from '../../../lib/db';
import { ensureCursos, linkAcceso, nuevoToken, vincularInscripcion } from '../../../lib/cursos';
import { leerPrecios } from '../../../lib/precios-vigentes';
import { origenPublico } from '../../../lib/mercadopago';
import { enviarAccesoCurso } from '../../../lib/email';
import { productoFormacion } from '../../../data/cursos';

export const prerender = false;

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

const ESTADOS = ['pagada', 'pendiente_pago', 'devuelta'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const uuidOk = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

// GET /api/admin/alumnas?estado=pagada&q=
// Compras de cursos (Formación) con el link de acceso de cada alumna.
export const GET: APIRoute = async ({ cookies, url, request }) => {
  if (!isAdmin(cookies)) return json({ ok: false, error: 'No autorizado' }, 401);
  const q = (url.searchParams.get('q') || '').trim().toLowerCase().slice(0, 100);
  const e = url.searchParams.get('estado') ?? 'pagada';
  const estado = ESTADOS.includes(e) ? e : null; // '' o 'todas' = todas
  const like = '%' + q.replace(/[%_\\]/g, '\\$&') + '%';
  try {
    const sql = getSql();
    await ensureCursos(sql);
    const filas = (await sql`
      select id, curso_id, curso_nombre, nombre, email, telefono, monto_esperado, mp_monto, mp_cuotas, paciente_id,
             estado, forma_pago, nota, token_acceso, created_at, pagado_at, acceso_enviado_at
        from inscripciones_cursos
       where (${estado}::text is null or estado = ${estado})
         and (${q} = '' or lower(email) like ${like} or lower(nombre) like ${like})
       order by coalesce(pagado_at, created_at) desc
       limit 1000
    `) as any[];
    const resumen = (await sql`
      select count(*)::int as ventas, coalesce(sum(coalesce(mp_monto, monto_esperado)), 0)::float as total
        from inscripciones_cursos where estado = 'pagada'
    `) as any[];
    const origin = origenPublico(request.url);
    // Avance de cada alumna en los cursos de esa compra (módulos hechos / total).
    const pids = [...new Set(filas.map((f) => f.paciente_id).filter(Boolean))] as string[];
    const prog = pids.length
      ? ((await sql`select paciente_id, curso_id, clase_id from progreso_cursos where paciente_id = any(${pids}::uuid[])`) as any[])
      : [];
    const avance = (f: any) => {
      const cursos = productoFormacion(f.curso_id)?.cursos ?? [];
      const total = cursos.reduce((t, c) => t + c.clases.length, 0);
      const hechos = prog.filter(
        (x) => x.paciente_id === f.paciente_id && cursos.some((c) => c.id === x.curso_id && c.clases.some((m) => m.id === x.clase_id))
      ).length;
      return { hechos, total };
    };
    return json({
      ok: true,
      resumen: resumen[0],
      alumnas: filas.map(({ token_acceso, ...f }) => ({
        ...f,
        avance: f.estado === 'pagada' && f.paciente_id ? avance(f) : null,
        // El link solo sirve (y solo se muestra) si está pagada.
        link: f.estado === 'pagada' ? linkAcceso(origin, token_acceso) : null,
      })),
    });
  } catch (err) {
    console.error('GET /api/admin/alumnas:', err instanceof Error ? err.message : err);
    return json({ ok: false, error: 'No se pudo leer la lista.' }, 500);
  }
};

// POST /api/admin/alumnas
//  { accion: 'reenviar', id }  → le vuelve a mandar el mail con su link.
//  { accion: 'alta', producto, nombre, email, telefono?, monto?, nota? } → acceso
//     dado a mano (pagó por transferencia, regalo): queda pagada y le llega el mail.
export const POST: APIRoute = async ({ cookies, request }) => {
  if (!isAdmin(cookies)) return json({ ok: false, error: 'No autorizado' }, 401);
  const b = (await request.json().catch(() => null)) as any;
  const origin = origenPublico(request.url);
  try {
    const sql = getSql();
    await ensureCursos(sql);

    if (b?.accion === 'reenviar') {
      if (!uuidOk(b.id)) return json({ ok: false, error: 'Datos inválidos' }, 400);
      const r = (await sql`
        select curso_nombre, nombre, email, token_acceso from inscripciones_cursos
         where id = ${b.id} and estado = 'pagada'
      `) as any[];
      if (!r.length) return json({ ok: false, error: 'Esa compra no está pagada.' }, 404);
      const ok = await enviarAccesoCurso({
        curso: r[0].curso_nombre,
        nombre: r[0].nombre,
        email: r[0].email,
        link: linkAcceso(origin, r[0].token_acceso),
        reenvio: true,
      });
      if (!ok) return json({ ok: false, error: 'No se pudo mandar el mail. Copiá el link y mandáselo por WhatsApp.' }, 502);
      await sql`update inscripciones_cursos set acceso_enviado_at = now() where id = ${b.id}`;
      return json({ ok: true });
    }

    if (b?.accion === 'alta') {
      const prod = productoFormacion(b.producto, await leerPrecios({ fresco: true }));
      const nombre = String(b.nombre ?? '').trim().slice(0, 120);
      const email = String(b.email ?? '').trim().toLowerCase().slice(0, 200);
      const telefono = String(b.telefono ?? '').replace(/[^\d+ ]/g, '').trim().slice(0, 30) || null;
      const nota = String(b.nota ?? '').trim().slice(0, 300) || null;
      const montoIn = b.monto === '' || b.monto == null ? null : Number(b.monto);
      if (!prod) return json({ ok: false, error: 'Elegí el curso.' }, 400);
      if (nombre.length < 2) return json({ ok: false, error: 'Escribí el nombre.' }, 400);
      if (!EMAIL_RE.test(email)) return json({ ok: false, error: 'Revisá el email: ahí le llega el acceso.' }, 400);
      if (montoIn != null && (!Number.isFinite(montoIn) || montoIn < 0 || montoIn > 1_000_000))
        return json({ ok: false, error: 'Revisá el monto.' }, 400);
      const monto = montoIn ?? prod.precio ?? 0;
      const token = nuevoToken();
      const r = (await sql`
        insert into inscripciones_cursos
          (curso_id, curso_nombre, nombre, email, telefono, monto_esperado, moneda, estado, token_acceso,
           forma_pago, nota, pagado_at)
        values (${prod.id}, ${prod.titulo}, ${nombre}, ${email}, ${telefono}, ${monto}, 'UYU', 'pagada', ${token},
                'manual', ${nota}, now())
        returning id
      `) as any[];
      // Mi cuenta: queda en su ficha (la crea si no es paciente).
      await vincularInscripcion(sql, r[0].id);
      const link = linkAcceso(origin, token);
      const enviado = await enviarAccesoCurso({ curso: prod.titulo, nombre, email, link });
      if (enviado) await sql`update inscripciones_cursos set acceso_enviado_at = now() where id = ${r[0].id}`;
      return json({ ok: true, enviado, link });
    }

    return json({ ok: false, error: 'Acción inválida' }, 400);
  } catch (err) {
    console.error('POST /api/admin/alumnas:', err instanceof Error ? err.message : err);
    return json({ ok: false, error: 'No se pudo completar.' }, 500);
  }
};
