/**
 * Formación: compra de cursos por Mercado Pago y envío del acceso.
 *
 * Interruptor: FORMACION_ACTIVA (apagado = la sección se ve como "próximamente",
 * no aparece en el menú y el servidor no cobra nada).
 *
 * Una compra es una fila de `inscripciones_cursos`. A Mercado Pago le pasamos
 * external_reference = 'curso:<id>' para que el webhook la distinga de las
 * reservas (que usan el uuid pelado). Al aprobarse el pago, la alumna recibe un
 * mail con su link personal /formacion/acceso/<token> (sin login).
 *
 * Mi cuenta (dic-2026, decisión de Sebas): al pagar, la compra se vincula a la
 * ficha de `pacientes` con ese email; si no existe, se crea una marcada
 * origen='formacion' ("Alumna"). La alumna ve sus cursos en Mi cuenta → Mis
 * cursos (que se abre con FORMACION_ACTIVA aunque el perfil completo esté
 * apagado), con cada módulo y su avance (`progreso_cursos`, por ficha). El link
 * personal sigue funcionando y marca el mismo avance.
 */
import { randomBytes } from 'node:crypto';
import { mismoMonto, formatMonto } from './compras';
import { alertarPagoSinTurno, notificarCursoPagado } from './email';
import { ensurePacientes } from './db';
import { normEmail, normTel } from './pacientes';
import { productoFormacion, cursoPorId, CURSOS, idYoutube, type Curso } from '../data/cursos';
import { LECTURA_INICIAL } from '../data/cursos-lectura';
import { textoAHtml } from './texto-curso';

export const PREFIJO_REF = 'curso:';

export function formacionActiva(): boolean {
  const v = String(process.env.FORMACION_ACTIVA ?? '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'si' || v === 'sí' || v === 'on';
}

export const nuevoToken = () => randomBytes(24).toString('base64url');

export async function ensureCursos(sql: any) {
  await sql`
    create table if not exists inscripciones_cursos (
      id uuid primary key default gen_random_uuid(),
      curso_id text not null,
      curso_nombre text not null,
      nombre text not null,
      email text not null,
      telefono text,
      monto_esperado numeric(10,2) not null,
      moneda text not null default 'UYU',
      estado text not null default 'pendiente_pago',
      token_acceso text not null unique,
      mp_preference_id text,
      mp_payment_id text,
      mp_estado text,
      mp_monto numeric(10,2),
      mp_cuotas integer,
      pagado_at timestamptz,
      acceso_enviado_at timestamptz,
      created_at timestamptz not null default now()
    )
  `;
  await sql`create index if not exists inscripciones_cursos_email on inscripciones_cursos (lower(email))`;
  // Cómo pagó: 'mercadopago' (web) o 'manual' (acceso que da Ceci desde el panel:
  // transferencia, regalo). Las de antes de esta columna son todas de Mercado Pago.
  await sql`alter table inscripciones_cursos add column if not exists forma_pago text not null default 'mercadopago'`;
  await sql`alter table inscripciones_cursos add column if not exists nota text`;
  // Regalo (dic-2026): quien compra no es la alumna. nombre/email de la fila son
  // de quien RECIBE el curso; acá queda quién lo pagó y su mensaje.
  await sql`alter table inscripciones_cursos add column if not exists regalo_de text`;
  await sql`alter table inscripciones_cursos add column if not exists regalo_de_email text`;
  await sql`alter table inscripciones_cursos add column if not exists regalo_mensaje text`;
  // Mi cuenta: a qué ficha pertenece la compra, y el avance de cada alumna.
  await ensurePacientes(sql);
  await sql`alter table pacientes add column if not exists origen text`;
  await sql`alter table inscripciones_cursos add column if not exists paciente_id uuid references pacientes(id) on delete set null`;
  await sql`create index if not exists inscripciones_cursos_paciente on inscripciones_cursos (paciente_id)`;
  await sql`
    create table if not exists progreso_cursos (
      paciente_id uuid not null references pacientes(id) on delete cascade,
      curso_id text not null,
      clase_id text not null,
      completado_at timestamptz not null default now(),
      primary key (paciente_id, curso_id, clase_id)
    )
  `;
  await sql`alter table progreso_cursos enable row level security`;
  // Lectura y video de cada módulo, editables en /admin → Cursos (dic-2026).
  await sql`
    create table if not exists contenido_cursos (
      curso_id text not null,
      clase_id text not null,
      texto text,
      video_url text,
      updated_at timestamptz not null default now(),
      primary key (curso_id, clase_id)
    )
  `;
  await sql`alter table contenido_cursos enable row level security`;
}

/** Lectura (texto del editor) y video de un módulo. `origen` dice de dónde sale el texto. */
export type ContenidoModulo = {
  texto: string;
  html: string;
  video: string | null;
  origen: 'panel' | 'borrador' | 'vacio';
  editado_at: string | null;
};
export type Contenidos = Record<string, Record<string, ContenidoModulo>>;

/**
 * Contenido de todos los módulos: lo cargado en /admin → Cursos; si un módulo no
 * tiene nada, el borrador inicial (src/data/cursos-lectura.ts) y el video del
 * código. Nunca lanza: si la base falla, usa lo del código.
 */
export async function contenidosCursos(sql: any): Promise<Contenidos> {
  let filas: any[] = [];
  try {
    await ensureCursos(sql);
    filas = (await sql`select curso_id, clase_id, texto, video_url, updated_at from contenido_cursos`) as any[];
  } catch (e) {
    console.error('Formación: no se pudo leer el contenido de los módulos:', e instanceof Error ? e.message : e);
  }
  const out: Contenidos = {};
  for (const c of CURSOS) {
    out[c.id] = {};
    for (const m of c.clases) {
      const f = filas.find((x) => x.curso_id === c.id && x.clase_id === m.id);
      const borrador = LECTURA_INICIAL[c.id]?.[m.id] ?? '';
      const texto = f?.texto != null ? String(f.texto) : borrador;
      const video = f ? (f.video_url ?? null) : m.url;
      out[c.id][m.id] = {
        texto,
        html: textoAHtml(texto),
        video: idYoutube(video) ? video : null,
        origen: f?.texto != null ? 'panel' : borrador ? 'borrador' : 'vacio',
        editado_at: f?.updated_at ? new Date(f.updated_at).toISOString() : null,
      };
    }
  }
  return out;
}

export const linkAcceso = (origin: string, token: string) => `${origin}/formacion/acceso/${token}`;

/**
 * Ficha de la alumna: la que ya tenga ese email, o una nueva marcada
 * origen='formacion'. Si la ficha no tenía teléfono, se completa (nunca se pisa).
 */
export async function fichaParaAlumna(sql: any, d: { nombre: string; email: string; telefono?: string | null }): Promise<string | null> {
  const e = normEmail(d.email);
  if (!e) return null;
  const t = normTel(d.telefono);
  const prev = (await sql`
    select id from pacientes where email_norm = ${e} order by updated_at desc limit 1
  `) as any[];
  if (prev.length) {
    if (t) {
      await sql`
        update pacientes set telefono = coalesce(telefono, ${String(d.telefono).trim()}), tel_norm = coalesce(tel_norm, ${t}),
               updated_at = now()
         where id = ${prev[0].id} and tel_norm is null
      `;
    }
    return prev[0].id;
  }
  const r = (await sql`
    insert into pacientes (nombre, email, email_norm, telefono, tel_norm, origen)
    values (${d.nombre.trim() || 'Sin nombre'}, ${d.email.trim()}, ${e}, ${t ? String(d.telefono).trim() : null}, ${t}, 'formacion')
    returning id
  `) as any[];
  return r[0]?.id ?? null;
}

/** Vincula una compra pagada a su ficha (creándola si hace falta). Devuelve el paciente_id. */
export async function vincularInscripcion(sql: any, inscripcionId: string): Promise<string | null> {
  const r = (await sql`
    select nombre, email, telefono, paciente_id from inscripciones_cursos where id = ${inscripcionId}
  `) as any[];
  if (!r.length) return null;
  if (r[0].paciente_id) return r[0].paciente_id;
  const pid = await fichaParaAlumna(sql, r[0]);
  if (pid) await sql`update inscripciones_cursos set paciente_id = ${pid} where id = ${inscripcionId} and paciente_id is null`;
  return pid;
}

/**
 * Cursos que tiene habilitados una ficha (compras pagadas; un pack habilita
 * todos sus cursos). También toma las compras con su email que todavía no
 * estaban vinculadas (por ejemplo, de antes de Mi cuenta) y las vincula.
 */
export async function cursosDeFicha(sql: any, pacienteId: string): Promise<{ curso: Curso; desde: string }[]> {
  await sql`
    update inscripciones_cursos i set paciente_id = p.id
      from pacientes p
     where p.id = ${pacienteId} and i.paciente_id is null and p.email_norm is not null
       and lower(i.email) = p.email_norm
  `;
  const filas = (await sql`
    select curso_id, pagado_at from inscripciones_cursos
     where paciente_id = ${pacienteId} and estado = 'pagada'
     order by pagado_at asc nulls last
  `) as any[];
  const vistos = new Map<string, { curso: Curso; desde: string }>();
  for (const f of filas) {
    for (const c of productoFormacion(f.curso_id)?.cursos ?? []) {
      if (!vistos.has(c.id)) vistos.set(c.id, { curso: c, desde: f.pagado_at ? new Date(f.pagado_at).toISOString() : '' });
    }
  }
  return [...vistos.values()];
}

/** Módulos hechos por curso: { [cursoId]: [claseId, ...] }. */
export async function progresoDeFicha(sql: any, pacienteId: string): Promise<Record<string, string[]>> {
  const filas = (await sql`
    select curso_id, clase_id from progreso_cursos where paciente_id = ${pacienteId}
  `) as any[];
  const out: Record<string, string[]> = {};
  for (const f of filas) (out[f.curso_id] ??= []).push(f.clase_id);
  return out;
}

/** Marca (o desmarca) un módulo como hecho. Valida que el módulo exista. */
export async function marcarModulo(sql: any, pacienteId: string, cursoId: string, claseId: string, hecho: boolean) {
  const c = cursoPorId(cursoId);
  if (!c || !c.clases.some((x) => x.id === claseId)) return false;
  if (hecho) {
    await sql`
      insert into progreso_cursos (paciente_id, curso_id, clase_id) values (${pacienteId}, ${cursoId}, ${claseId})
      on conflict do nothing
    `;
  } else {
    await sql`delete from progreso_cursos where paciente_id = ${pacienteId} and curso_id = ${cursoId} and clase_id = ${claseId}`;
  }
  return true;
}

/**
 * Webhook de Mercado Pago para una referencia 'curso:<id>'. Valida monto y
 * moneda contra lo que fijó el servidor; idempotente (manda el acceso una vez).
 */
export async function procesarPagoCurso(sql: any, pago: any, paymentId: string, ref: string, origin: string) {
  const id = ref.slice(PREFIJO_REF.length);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  await ensureCursos(sql);
  const rows = (await sql`select * from inscripciones_cursos where id = ${id}`) as any[];
  const ins = rows[0];
  if (!ins) return;

  const estado: string = pago.status;
  const pagado = typeof pago.transaction_amount === 'number' ? pago.transaction_amount : null;
  const cuotas = Number.isInteger(pago.installments) ? Number(pago.installments) : null;

  if (estado !== 'approved') {
    if (estado === 'refunded' || estado === 'charged_back') {
      // Devolución: se corta el acceso.
      const upd = (await sql`
        update inscripciones_cursos set estado = 'devuelta', mp_estado = ${estado}
         where id = ${id} and estado = 'pagada' and mp_payment_id = ${paymentId}
         returning id
      `) as any[];
      if (upd.length) {
        await alertarPagoSinTurno({
          motivo: `Se devolvió el pago del curso "${ins.curso_nombre}" (o hubo un contracargo). Su acceso quedó desactivado.`,
          paymentId,
          reservaId: id,
          nombre: ins.nombre,
          telefono: ins.telefono ?? '',
          email: ins.email,
          monto: pagado,
        });
      }
      return;
    }
    await sql`
      update inscripciones_cursos set mp_payment_id = ${paymentId}, mp_estado = ${estado}
       where id = ${id} and estado = 'pendiente_pago'
    `;
    return;
  }

  const esperado = Number(ins.monto_esperado);
  const ok = pagado != null && mismoMonto(pagado, esperado) && (pago.currency_id ?? 'UYU') === ins.moneda;
  if (!ok) {
    console.error(`MP webhook: curso con monto distinto (esperado ${esperado}, pagado ${pagado}) inscripción ${id}`);
    await sql`
      update inscripciones_cursos set mp_payment_id = ${paymentId}, mp_estado = 'approved_monto_distinto', mp_monto = ${pagado}
       where id = ${id}
    `;
    await alertarPagoSinTurno({
      motivo: `Pago del curso "${ins.curso_nombre}" por ${pagado ?? '?'} ${pago.currency_id ?? '?'}, pero el precio registrado es ${esperado} ${ins.moneda}. NO se envió el acceso.`,
      paymentId,
      reservaId: id,
      nombre: ins.nombre,
      telefono: ins.telefono ?? '',
      email: ins.email,
      monto: pagado,
    });
    return;
  }

  const upd = (await sql`
    update inscripciones_cursos
       set estado = 'pagada', mp_payment_id = ${paymentId}, mp_estado = 'approved',
           mp_monto = ${pagado}, mp_cuotas = ${cuotas}, pagado_at = now()
     where id = ${id} and estado = 'pendiente_pago'
     returning token_acceso
  `) as any[];
  if (!upd.length) return;

  // Mi cuenta: la compra queda en su ficha (si falla, el acceso por link sigue andando).
  try {
    await vincularInscripcion(sql, id);
  } catch (e) {
    console.error('Formación: no se pudo vincular la compra a la ficha:', e instanceof Error ? e.message : e);
  }

  const enviado = await notificarCursoPagado({
    curso: ins.curso_nombre,
    nombre: ins.nombre,
    email: ins.email,
    telefono: ins.telefono,
    monto: formatMonto(pagado as number, ins.moneda),
    cuotas,
    link: linkAcceso(origin, upd[0].token_acceso),
    regalo: ins.regalo_de_email ? { de: ins.regalo_de || 'Alguien', deEmail: ins.regalo_de_email, mensaje: ins.regalo_mensaje } : null,
  });
  if (enviado) await sql`update inscripciones_cursos set acceso_enviado_at = now() where id = ${id}`;
}
