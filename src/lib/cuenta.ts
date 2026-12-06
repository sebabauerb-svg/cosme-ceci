/**
 * PERFIL DE PACIENTE ("Mi cuenta")
 * ================================
 * La paciente entra con un link mágico que le llega por email (sin
 * contraseña). Su cuenta es su ficha de `pacientes`, encontrada por el email:
 * la web no crea cuentas sola. Ve sus turnos, las indicaciones para casa que
 * Ceci le dejó y su plan, y completa "Mi registro" (cómo siente la piel, qué
 * productos usa), que Ceci ve en la ficha del panel.
 *
 * NO ve lo clínico interno de Ceci: anamnesis, qué se hizo y con qué
 * parámetros, tolerancia, nota de evolución, protocolo ni fotos.
 *
 * Todo está apagado hasta PERFIL_PACIENTES_ACTIVO=true (páginas y APIs dan 404
 * y no sale ningún mail). Tablas: ensurePerfil en db.ts.
 */

import crypto from 'node:crypto';
import type { AstroCookies } from 'astro';
import { normEmail, hoyUY } from './pacientes';
import { NOMBRE_MODALIDAD } from './reprogramar';
import { HABITOS, MAX_PRODUCTOS, MOMENTOS, OBJETIVOS, PASOS, SENSACIONES } from '../data/registro';
import { formacionActiva } from './cursos';

export const perfilActivo = () => process.env.PERFIL_PACIENTES_ACTIVO === 'true';

/**
 * ¿Se puede entrar a Mi cuenta? Con el perfil completo prendido, o con
 * Formación prendida (dic-2026: en ese caso Mi cuenta muestra solo "Mis
 * cursos"; turnos, registro y recomendaciones siguen tras perfilActivo()).
 */
export const cuentaActiva = () => perfilActivo() || formacionActiva();

export const PACIENTE_COOKIE = 'cg_paciente';
export const ACCESO_MIN = 20;          // el link que pide ella vence a los 20 minutos
export const INVITACION_MIN = 72 * 60; // el que le manda Ceci para el registro, a los 3 días
/**
 * Sesión: queda conectada 90 días en ese dispositivo, y cada vez que entra se
 * renueva (si le quedan menos de 60). Así, quien usa su cuenta aunque sea una
 * vez cada dos meses no vuelve a pedir el link. "Salir" la cierra.
 */
export const SESION_DIAS = 90;
const RENOVAR_SI_QUEDAN_DIAS = 60;

/**
 * Solo para probar en un preview: con PERFIL_LINK_EN_PANTALLA=true, fuera de
 * producción y solo para direcciones de prueba de Resend (@resend.dev), el
 * link se muestra en pantalla en vez de tener que abrir el mail. Con un email
 * real nunca: así nadie entra a la ficha de otra persona desde un preview.
 */
export const linkEnPantalla = (email: string) =>
  process.env.PERFIL_LINK_EN_PANTALLA === 'true' &&
  process.env.VERCEL_ENV !== 'production' &&
  email.endsWith('@resend.dev');

const hash = (t: string) => crypto.createHash('sha256').update(t).digest('hex');
const nuevoToken = () => crypto.randomBytes(32).toString('base64url');
export const tokenFormaOk = (t: unknown): t is string => typeof t === 'string' && /^[A-Za-z0-9_-]{43}$/.test(t);

export type Paciente = {
  id: string;
  nombre: string;
  email: string | null;
  telefono: string | null;
  registro_consentimiento_at: string | null;
  /** Cuándo confirmó ella su nombre y teléfono en "Mis datos" (null = nunca). */
  datos_at?: string | null;
};

/** Ficha con ese email. Si hubiera duplicadas, la más reciente. */
export async function pacientePorEmail(sql: any, email: unknown): Promise<{ id: string; nombre: string; email: string } | null> {
  const e = normEmail(email);
  if (!e) return null;
  const rows = (await sql`
    select id, nombre, email from pacientes where email_norm = ${e}
     order by updated_at desc limit 1
  `) as any[];
  return rows[0] ?? null;
}

export const DESTINOS = ['turnos', 'registro', 'recomendaciones', 'cursos', 'mensajes'] as const;
export const rutaDestino = (d: string | null | undefined) =>
  d === 'registro' ? '/mi-cuenta/registro'
    : d === 'recomendaciones' ? '/mi-cuenta/recomendaciones'
      : d === 'cursos' ? '/mi-cuenta/cursos'
        : d === 'mensajes' ? '/mi-cuenta/mensajes'
          : '/mi-cuenta';

/** Crea un link mágico de un solo uso. Devuelve el token (va solo en el mail). */
export async function crearAcceso(sql: any, pacienteId: string, destino: string | null = null, minutos = ACCESO_MIN): Promise<string> {
  const token = nuevoToken();
  const d = destino && (DESTINOS as readonly string[]).includes(destino) ? destino : null;
  await sql`
    insert into pacientes_accesos (paciente_id, token_hash, destino, expira_at)
    values (${pacienteId}, ${hash(token)}, ${d}, now() + make_interval(mins => ${minutos}))
  `;
  // Limpieza de vencidos de paso (no hace falta un cron).
  await sql`delete from pacientes_accesos where expira_at < now() - interval '7 days'`;
  return token;
}

export const linkAcceso = (base: string, token: string) => `${base}/mi-cuenta/entrar?t=${encodeURIComponent(token)}`;

/** Canjea el link (una sola vez, dentro del plazo). */
export async function canjearAcceso(sql: any, token: string): Promise<{ pacienteId: string; destino: string | null } | null> {
  const rows = (await sql`
    update pacientes_accesos set usado_at = now()
     where token_hash = ${hash(token)} and usado_at is null and expira_at > now()
    returning paciente_id, destino
  `) as any[];
  return rows[0] ? { pacienteId: rows[0].paciente_id, destino: rows[0].destino } : null;
}

export async function crearSesion(sql: any, cookies: AstroCookies, pacienteId: string) {
  const token = nuevoToken();
  await sql`
    insert into pacientes_sesiones (paciente_id, token_hash, expira_at)
    values (${pacienteId}, ${hash(token)}, now() + make_interval(days => ${SESION_DIAS}))
  `;
  await sql`delete from pacientes_sesiones where expira_at < now()`;
  cookies.set(PACIENTE_COOKIE, token, {
    httpOnly: true,
    secure: !import.meta.env.DEV,
    sameSite: 'lax', // lax: llega desde el link del mail
    path: '/',
    maxAge: SESION_DIAS * 24 * 3600,
  });
}

/** La paciente conectada, o null. */
export async function pacienteActual(sql: any, cookies: AstroCookies): Promise<Paciente | null> {
  const t = cookies.get(PACIENTE_COOKIE)?.value;
  if (!tokenFormaOk(t)) return null;
  const rows = (await sql`
    select p.id, p.nombre, p.email, p.telefono, p.registro_consentimiento_at::text as registro_consentimiento_at,
           p.datos_at::text as datos_at, s.id as sesion_id,
           s.expira_at < now() + make_interval(days => ${RENOVAR_SI_QUEDAN_DIAS}) as renovar
      from pacientes_sesiones s join pacientes p on p.id = s.paciente_id
     where s.token_hash = ${hash(t)} and s.expira_at > now()
  `) as any[];
  const p = rows[0];
  if (!p) return null;
  if (p.renovar) {
    // Renovación deslizante: no hace falta pedir otro link mientras la use.
    try {
      await sql`update pacientes_sesiones set expira_at = now() + make_interval(days => ${SESION_DIAS}) where id = ${p.sesion_id}`;
      cookies.set(PACIENTE_COOKIE, t, {
        httpOnly: true, secure: !import.meta.env.DEV, sameSite: 'lax', path: '/', maxAge: SESION_DIAS * 24 * 3600,
      });
    } catch { /* si no se pudo renovar, sigue la sesión que tenía */ }
  }
  const { sesion_id: _s, renovar: _r, ...paciente } = p;
  return paciente as Paciente;
}

// ---------- Mis datos (nombre, apellido y teléfono que carga ella) ----------

/** ¿Hay que pedirle sus datos? Si nunca los confirmó y el nombre de la ficha no
 *  parece completo (una sola palabra, o algo como "x"), o no tiene teléfono. */
export function faltanDatos(p: Pick<Paciente, 'nombre' | 'telefono' | 'datos_at'>): boolean {
  if (p.datos_at) return false;
  const palabras = String(p.nombre ?? '').trim().split(/\s+/).filter((w) => w.length >= 2);
  return palabras.length < 2 || !p.telefono || !p.telefono.replace(/\D/g, '');
}

/** "Ana Laura Pérez Gómez" → { nombre: 'Ana Laura', apellido: 'Pérez Gómez' } (mejor esfuerzo, para precargar). */
export function partirNombre(completo: string | null | undefined): { nombre: string; apellido: string } {
  const w = String(completo ?? '').trim().split(/\s+/).filter(Boolean);
  if (w.length < 2 || w.join(' ').length < 3) return { nombre: w.length === 1 && w[0].length >= 2 ? w[0] : '', apellido: '' };
  if (w.length === 2) return { nombre: w[0], apellido: w[1] };
  if (w.length === 3) return { nombre: w[0], apellido: w.slice(1).join(' ') };
  return { nombre: w.slice(0, 2).join(' '), apellido: w.slice(2).join(' ') };
}

const soloLetras = /^[\p{L}][\p{L}\p{M}' .-]*$/u;
export function datosValidos(b: any):
  | { ok: true; nombre: string; apellido: string; telefono: string }
  | { ok: false; error: string; campo: string } {
  const limpio = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const nombre = limpio(b?.nombre, 60);
  const apellido = limpio(b?.apellido, 60);
  const telefono = limpio(b?.telefono, 40);
  if (nombre.length < 2 || !soloLetras.test(nombre)) return { ok: false, campo: 'nombre', error: 'Escribí tu nombre.' };
  if (apellido.length < 2 || !soloLetras.test(apellido)) return { ok: false, campo: 'apellido', error: 'Escribí tu apellido.' };
  const digitos = telefono.replace(/\D/g, '');
  if (digitos.length < 8 || digitos.length > 15) return { ok: false, campo: 'telefono', error: 'Revisá tu celular: por ejemplo 099 123 456.' };
  return { ok: true, nombre, apellido, telefono };
}

export async function cerrarSesion(sql: any, cookies: AstroCookies) {
  const t = cookies.get(PACIENTE_COOKIE)?.value;
  if (tokenFormaOk(t)) await sql`delete from pacientes_sesiones where token_hash = ${hash(t)}`;
  cookies.delete(PACIENTE_COOKIE, { path: '/' });
}

// ---------- Lo que ve la paciente ----------

/** Sus turnos (sin los vencidos ni rechazados que nunca existieron para ella). */
export async function turnosDe(sql: any, pacienteId: string) {
  return (await sql`
    select r.id, r.estado::text as estado, r.modalidad, coalesce(s.nombre, '') as sede,
           r.fecha::text as fecha, to_char(r.hora,'HH24:MI') as hora, r.token_gestion,
           r.tratamientos, r.notas, pl.tratamiento as plan_tratamiento, r.producto,
           (r.reserva_grupo is not null or exists (select 1 from reservas g where g.reserva_grupo = r.id)) as en_grupo
      from reservas r left join sedes s on s.id = r.sede_id
      left join planes pl on pl.id = r.plan_id
     where r.paciente_id = ${pacienteId}
       and r.estado in ('confirmada', 'a_confirmar', 'pendiente_pago')
       and r.fecha is not null
     order by r.fecha desc, r.hora desc nulls last
     limit 100
  `) as any[];
}

/**
 * Recomendaciones: SOLO las indicaciones para casa de cada consulta (el panel
 * avisa que las ve la paciente) y los planes en curso con su avance. Nada de
 * hizo, tolerancia, evolución, protocolo ni anamnesis.
 */
export async function recomendacionesDe(sql: any, pacienteId: string) {
  const indicaciones = (await sql`
    select r.fecha::text as fecha, r.modalidad, r.tratamientos, r.indicaciones,
           r.proxima_fecha::text as proxima_fecha
      from reservas r
     where r.paciente_id = ${pacienteId} and r.estado = 'confirmada'
       and coalesce(btrim(r.indicaciones), '') <> ''
     order by r.fecha desc nulls last
     limit 50
  `) as any[];
  const planes = (await sql`
    select pl.tratamiento, pl.sesiones, pl.frecuencia, pl.estado,
           (select count(*)::int from reservas r where r.plan_id = pl.id and r.estado = 'confirmada'
              and r.fecha <= ${hoyUY()}::date) as hechas,
           (select max(r.proxima_fecha)::text from reservas r where r.plan_id = pl.id and r.estado = 'confirmada') as proxima_fecha
      from planes pl
     where pl.paciente_id = ${pacienteId} and pl.estado in ('en_curso', 'pausado')
     order by pl.created_at desc
  `) as any[];
  return { indicaciones, planes };
}

export async function registrosDe(sql: any, pacienteId: string) {
  return (await sql`
    select g.id, g.fecha::text as fecha, g.nota, g.sensaciones, g.sensaciones_texto, g.objetivos, g.objetivos_texto,
           g.productos, g.cambios, g.habitos, g.created_at,
           -- Portal (ensurePortal): check-in, reacciones, adherencia, visto por Ceci y fotos de ella.
           g.tipo, g.reacciones, g.reacciones_texto, g.adherencia, g.adherencia_texto, g.visto_at,
           r.fecha::text as sesion_fecha,
           coalesce((select array_agg(f.id order by f.created_at) from fotos f
                      where f.registro_id = g.id and f.origen = 'paciente'), '{}') as fotos
      from registros_piel g left join reservas r on r.id = g.reserva_id
     where g.paciente_id = ${pacienteId}
     order by g.fecha desc, g.created_at desc
     limit 100
  `) as any[];
}

// ---------- Validación de "Mi registro" ----------

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const deLista = (v: unknown, lista: readonly string[]) =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && lista.includes(x)))] : [];
const unoDe = (v: unknown, lista: readonly string[]) => (typeof v === 'string' && lista.includes(v) ? v : null);

export type Producto = { momento: string | null; paso: string | null; producto: string };

export function registroValido(b: any) {
  const n = Number(b?.nota);
  const productos: Producto[] = (Array.isArray(b?.productos) ? b.productos : [])
    .map((p: any) => ({ momento: unoDe(p?.momento, MOMENTOS), paso: unoDe(p?.paso, PASOS), producto: str(p?.producto, 160) }))
    .filter((p: Producto) => p.producto)
    .slice(0, MAX_PRODUCTOS);
  const r = {
    fecha: hoyUY(),
    nota: Number.isInteger(n) && n >= 1 && n <= 5 ? n : null,
    sensaciones: deLista(b?.sensaciones, SENSACIONES),
    sensaciones_texto: str(b?.sensaciones_texto, 2000),
    objetivos: deLista(b?.objetivos, OBJETIVOS),
    objetivos_texto: str(b?.objetivos_texto, 2000),
    productos,
    cambios: str(b?.cambios, 2000),
    habitos: deLista(b?.habitos, HABITOS),
  };
  const vacio = !r.nota && !r.sensaciones.length && !r.sensaciones_texto && !r.objetivos.length &&
    !r.objetivos_texto && !r.productos.length && !r.cambios && !r.habitos.length;
  return vacio ? null : r;
}

/** Nombre de la consulta para mostrarle a la paciente. */
export function nombreConsulta(r: { modalidad?: string | null; tratamientos?: any; notas?: string | null; plan_tratamiento?: string | null }) {
  const t = Array.isArray(r.tratamientos) && r.tratamientos[0]?.nombre;
  if (t) return String(t);
  if (r.plan_tratamiento) return `Sesión de ${r.plan_tratamiento}`;
  if (!r.modalidad || r.modalidad === 'manual') return 'Consulta';
  return NOMBRE_MODALIDAD[r.modalidad] ?? 'Consulta';
}
