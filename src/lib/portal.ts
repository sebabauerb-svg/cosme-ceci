/**
 * PORTAL DE PACIENTES (dic-2026)
 * ==============================
 * Encima de "Mi cuenta" (src/lib/cuenta.ts). Suma:
 *  - el check-in "¿Cómo venís?" después de cada sesión (fila de registros_piel
 *    con tipo 'checkin'): nota, reacciones, si siguió las indicaciones, fotos;
 *  - mensajes con Ceci: una conversación por paciente (mensajes_paciente);
 *  - fotos que manda la paciente (tabla fotos, origen 'paciente'): privadas,
 *    en la base, nunca en Blob.
 * Ceci lo ve y responde en la ficha del panel y en Hoy ("Te escribieron").
 *
 * Interruptores (todo apagado por defecto):
 *  - PORTAL_MENSAJES_ACTIVO=true (además de PERFIL_PACIENTES_ACTIVO): muestra
 *    el check-in y los mensajes. Aparte del perfil para poder prender las
 *    cuentas sin comprometer a Ceci a responder mensajes.
 *  - PORTAL_AVISOS_ACTIVO=true: mails "te escribió" a Ceci y "Ceci te
 *    respondió" a la paciente. Solo en producción. Nunca llevan el contenido.
 *
 * Privacidad: la paciente sale SIEMPRE de la cookie de sesión, nunca del
 * pedido; cada registro, mensaje o foto se busca con paciente_id = la suya.
 */

import { crearAcceso, linkAcceso, perfilActivo } from './cuenta';
import { avisarCeciPortal, avisarRespuestaPaciente } from './email';
import { hoyUY } from './pacientes';
import { tipoImagen, fotosBytes, fotosTopeMB } from './seguimiento';
import {
  ADHERENCIA, MAX_CHECKINS_DIA, MAX_FOTOS_DIA, MAX_FOTOS_ENVIO, MAX_MENSAJES_DIA, REACCIONES, SIN_REACCION,
} from '../data/registro';

export const portalActivo = () => perfilActivo() && process.env.PORTAL_MENSAJES_ACTIVO === 'true';
/** Mails del portal: solo con el interruptor y en producción (los previews tienen datos reales). */
export const avisosPortalActivos = () =>
  process.env.PORTAL_AVISOS_ACTIVO === 'true' && process.env.VERCEL_ENV === 'production';

const MB = 1024 * 1024;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const uuidOk = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

// ---------- Check-in ----------

/** La última sesión confirmada que ya pasó (a la que responde el check-in). */
export async function ultimaSesion(sql: any, pacienteId: string) {
  const r = (await sql`
    select r.id, r.fecha::text as fecha, r.modalidad, r.tratamientos, pl.tratamiento as plan_tratamiento,
           exists (select 1 from registros_piel g where g.reserva_id = r.id and g.tipo = 'checkin') as respondida
      from reservas r left join planes pl on pl.id = r.plan_id
     where r.paciente_id = ${pacienteId} and r.estado = 'confirmada'
       and r.fecha is not null and r.fecha <= ${hoyUY()}::date
     order by r.fecha desc, r.hora desc nulls last
     limit 1
  `) as any[];
  return r[0] ?? null;
}

export function checkinValido(b: any) {
  const n = Number(b?.nota);
  const reacciones = Array.isArray(b?.reacciones)
    ? [...new Set(b.reacciones.filter((x: unknown): x is string => typeof x === 'string' && (REACCIONES as readonly string[]).includes(x)))]
    : [];
  const r = {
    nota: Number.isInteger(n) && n >= 1 && n <= 5 ? n : null,
    // "Nada fuera de lo esperado" no se combina con una reacción.
    reacciones: reacciones.length > 1 ? reacciones.filter((x) => x !== SIN_REACCION) : reacciones,
    reacciones_texto: str(b?.reacciones_texto, 2000),
    adherencia: typeof b?.adherencia === 'string' && (ADHERENCIA as readonly string[]).includes(b.adherencia) ? b.adherencia : null,
    adherencia_texto: str(b?.adherencia_texto, 2000),
    cambios: str(b?.comentario, 2000),
  };
  const vacio = !r.nota && !r.reacciones.length && !r.reacciones_texto && !r.adherencia && !r.adherencia_texto && !r.cambios;
  return vacio ? null : r;
}

/** ¿Marcó alguna reacción? (para ordenar y resaltar en el panel). */
export const conReaccion = (reacciones?: string[] | null) => (reacciones ?? []).some((x) => x !== SIN_REACCION);

export async function checkinsHoy(sql: any, pacienteId: string): Promise<number> {
  const r = (await sql`
    select count(*)::int as n from registros_piel
     where paciente_id = ${pacienteId} and tipo = 'checkin' and created_at > now() - interval '1 day'
  `) as any[];
  return r[0]?.n ?? 0;
}

// ---------- Mensajes ----------

export async function mensajesDe(sql: any, pacienteId: string) {
  return (await sql`
    select m.id, m.autor, m.texto, m.created_at, m.leido_at, pl.tratamiento as sobre,
           coalesce((select array_agg(f.id order by f.created_at) from fotos f where f.mensaje_id = m.id), '{}') as fotos
      from mensajes_paciente m left join planes pl on pl.id = m.plan_id
     where m.paciente_id = ${pacienteId}
     order by m.created_at asc
     limit 300
  `) as any[];
}

export async function mensajesHoy(sql: any, pacienteId: string): Promise<number> {
  const r = (await sql`
    select count(*)::int as n from mensajes_paciente
     where paciente_id = ${pacienteId} and autor = 'paciente' and created_at > now() - interval '1 day'
  `) as any[];
  return r[0]?.n ?? 0;
}

/** Respuestas de Ceci que la paciente todavía no vio. */
export async function respuestasSinLeer(sql: any, pacienteId: string): Promise<number> {
  const r = (await sql`
    select count(*)::int as n from mensajes_paciente
     where paciente_id = ${pacienteId} and autor = 'ceci' and leido_at is null
  `) as any[];
  return r[0]?.n ?? 0;
}

/** Planes de la paciente que puede elegir como "sobre qué" (el plan es suyo). */
export async function planesParaMensaje(sql: any, pacienteId: string) {
  return (await sql`
    select id, tratamiento from planes
     where paciente_id = ${pacienteId} and estado in ('en_curso', 'pausado')
     order by created_at desc
  `) as any[];
}

export { MAX_MENSAJES_DIA, MAX_CHECKINS_DIA };

// ---------- Fotos de la paciente ----------

/**
 * Saca de un JPEG los bloques de metadatos (EXIF con la ubicación GPS, XMP,
 * IPTC). El navegador ya re-codifica la foto en un canvas (que no copia
 * EXIF); esto es por si llega una foto sin pasar por ahí.
 */
export function sinMetadatos(buf: Buffer): Buffer {
  if (!(buf[0] === 0xff && buf[1] === 0xd8)) return buf;
  const partes: Buffer[] = [buf.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) return buf; // estructura rara: se deja como vino
    const marca = buf[i + 1];
    if (marca === 0xda) { partes.push(buf.subarray(i)); return Buffer.concat(partes); } // empieza la imagen
    const largo = buf.readUInt16BE(i + 2);
    const fin = i + 2 + largo;
    if (largo < 2 || fin > buf.length) return buf;
    // APP1 (EXIF/XMP) y APP13 (IPTC) afuera; el resto (tablas, JFIF) se queda.
    if (marca !== 0xe1 && marca !== 0xed) partes.push(buf.subarray(i, fin));
    i = fin;
  }
  return buf;
}

export type DestinoFoto = { registro_id: string } | { mensaje_id: string };

/**
 * Guarda una foto que manda la paciente, atada a un registro o mensaje SUYO.
 * Devuelve el id o un error para mostrarle.
 */
export async function guardarFotoPaciente(
  sql: any, pacienteId: string, destino: DestinoFoto, datosB64: unknown, miniB64: unknown,
): Promise<{ id: string } | { error: string; status: number }> {
  const datos = sinMetadatos(Buffer.from(String(datosB64 ?? ''), 'base64'));
  const mini = sinMetadatos(Buffer.from(String(miniB64 ?? ''), 'base64'));
  if (tipoImagen(datos) !== 'image/jpeg' || tipoImagen(mini) !== 'image/jpeg')
    return { error: 'No pudimos leer la foto. Probá con otra.', status: 400 };
  if (datos.length > 1.5 * MB || mini.length > 150 * 1024) return { error: 'La foto es demasiado grande.', status: 400 };

  const regId = 'registro_id' in destino ? destino.registro_id : null;
  const menId = 'mensaje_id' in destino ? destino.mensaje_id : null;
  // El registro o mensaje tiene que ser de ella (y un mensaje, escrito por ella).
  const dueño = (regId
    ? await sql`select fecha::text as fecha from registros_piel where id = ${regId} and paciente_id = ${pacienteId}`
    : await sql`select (created_at at time zone 'America/Montevideo')::date::text as fecha from mensajes_paciente
                 where id = ${menId} and paciente_id = ${pacienteId} and autor = 'paciente'`) as any[];
  if (!dueño.length) return { error: 'No encontramos a qué va esta foto.', status: 404 };

  const cuenta = (await sql`
    select count(*) filter (where ${regId}::uuid is not null and registro_id = ${regId}::uuid
                               or ${menId}::uuid is not null and mensaje_id = ${menId}::uuid)::int as envio,
           count(*) filter (where created_at > now() - interval '1 day')::int as dia
      from fotos where paciente_id = ${pacienteId} and origen = 'paciente'
  `) as any[];
  if ((cuenta[0]?.envio ?? 0) >= MAX_FOTOS_ENVIO) return { error: `Podés mandar hasta ${MAX_FOTOS_ENVIO} fotos por vez.`, status: 409 };
  if ((cuenta[0]?.dia ?? 0) >= MAX_FOTOS_DIA) return { error: 'Llegaste al tope de fotos por hoy. Probá mañana.', status: 429 };
  if ((await fotosBytes(sql)) + datos.length + mini.length > fotosTopeMB() * MB) {
    console.error('portal: se llenó el espacio para fotos');
    return { error: 'Ahora no podemos guardar fotos. Contáselo a Ceci con palabras.', status: 507 };
  }
  const r = (await sql`
    insert into fotos (paciente_id, fecha, mime, datos, mini, bytes, origen, registro_id, mensaje_id)
    values (${pacienteId}, ${dueño[0].fecha}, 'image/jpeg', decode(${datos.toString('hex')}, 'hex'),
            decode(${mini.toString('hex')}, 'hex'), ${datos.length + mini.length}, 'paciente', ${regId}, ${menId})
    returning id
  `) as any[];
  return { id: String(r[0].id) };
}

// ---------- Panel: lo que espera a Ceci ----------

/**
 * Pacientes con algo sin ver: mensajes sin leer y registros/check-ins sin ver.
 * Primero las que marcaron una reacción; después, la más vieja.
 */
export async function pendientesPortal(sql: any) {
  const filas = (await sql`
    with m as (
      select paciente_id, count(*)::int as mensajes, min(created_at) as desde,
             (array_agg(texto order by created_at desc))[1] as ultimo
        from mensajes_paciente where autor = 'paciente' and leido_at is null
       group by paciente_id
    ), g as (
      select paciente_id, count(*)::int as registros, min(created_at) as desde,
             bool_or(tipo = 'checkin' and exists (select 1 from unnest(coalesce(reacciones, '{}')) x where x <> ${SIN_REACCION})) as reaccion,
             (array_agg(id order by created_at desc))[1] as ult_id
        from registros_piel where visto_at is null
       group by paciente_id
    )
    -- Las reacciones del último registro van por id: array_agg de arrays de
    -- distinto largo (un registro sin reacciones y un check-in con una) falla
    -- en Postgres con "cannot accumulate arrays of different dimensionality".
    select p.id, p.nombre, coalesce(m.mensajes, 0) as mensajes, coalesce(g.registros, 0) as registros,
           coalesce(g.reaccion, false) as reaccion, m.ultimo, coalesce(u.reacciones, '{}') as ult_reacciones, u.nota as ult_nota,
           least(m.desde, g.desde) as desde
      from pacientes p
      left join m on m.paciente_id = p.id
      left join g on g.paciente_id = p.id
      left join registros_piel u on u.id = g.ult_id
     where m.paciente_id is not null or g.paciente_id is not null
     order by coalesce(g.reaccion, false) desc, least(m.desde, g.desde) asc
     limit 50
  `) as any[];
  return filas.map((f) => ({ ...f, ultimo: f.ultimo ? String(f.ultimo).slice(0, 140) : null }));
}

// ---------- Avisos por mail (PORTAL_AVISOS_ACTIVO, solo producción) ----------

/** A Ceci, como mucho un mail por hora por paciente. Nunca rompe el envío de la paciente. */
export async function avisarACeci(sql: any, base: string, p: { id: string; nombre: string }, tipo: 'mensaje' | 'checkin') {
  if (!avisosPortalActivos()) return;
  try {
    const r = (await sql`
      update pacientes set portal_aviso_at = now()
       where id = ${p.id} and (portal_aviso_at is null or portal_aviso_at < now() - interval '1 hour')
      returning id
    `) as any[];
    if (r.length) await avisarCeciPortal({ nombre: p.nombre, tipo, panel: `${base}/admin#hoy` });
  } catch (e) {
    console.error('portal: aviso a Ceci', e instanceof Error ? e.message : e);
  }
}

export const RESPUESTA_LINK_MIN = 72 * 60; // el link del mail "Ceci te respondió" vale 3 días

/** A la paciente: "Ceci te respondió", con un link de entrada a sus mensajes. */
export async function avisarRespuesta(sql: any, base: string, pacienteId: string): Promise<'enviado' | 'apagado' | 'sin-email' | 'error'> {
  if (!avisosPortalActivos()) return 'apagado';
  try {
    const f = (await sql`select nombre, email from pacientes where id = ${pacienteId}`) as any[];
    if (!f[0]?.email) return 'sin-email';
    const token = await crearAcceso(sql, pacienteId, 'mensajes', RESPUESTA_LINK_MIN);
    const ok = await avisarRespuestaPaciente({ nombre: f[0].nombre, email: f[0].email, link: linkAcceso(base, token), vence: '3 días' });
    return ok ? 'enviado' : 'error';
  } catch (e) {
    console.error('portal: aviso a la paciente', e instanceof Error ? e.message : e);
    return 'error';
  }
}
