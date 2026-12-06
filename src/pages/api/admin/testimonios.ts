import type { APIRoute } from 'astro';
import { getSql, ensurePacientes } from '../../../lib/db';
import { isAdmin } from '../../../lib/admin';
import { ensureTestimonios, MIN_PUBLICADOS } from '../../../lib/testimonios';

export const prerender = false;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Testimonios de pacientes, lado de Ceci (src/lib/testimonios.ts).
 * GET  → todos menos los retirados, pendientes primero.
 * POST { accion: 'aprobar' | 'rechazar' | 'pendiente', id } → cambia el estado.
 * Ceci no edita el texto: lo aprueba tal cual o no lo publica.
 */
export const GET: APIRoute = async ({ cookies }) => {
  if (!isAdmin(cookies)) return json({ ok: false, error: 'No autorizado' }, 401);
  try {
    const sql = getSql();
    await ensurePacientes(sql);
    await ensureTestimonios(sql);
    const testimonios = (await sql`
      select t.id, t.texto, t.firma, t.ciudad, t.estado, t.created_at, t.revisado_at, p.nombre as paciente, t.paciente_id
        from testimonios t left join pacientes p on p.id = t.paciente_id
       where t.estado <> 'retirado'
       order by (t.estado = 'pendiente') desc, t.created_at desc
       limit 200
    `) as any[];
    const aprobados = testimonios.filter((t) => t.estado === 'aprobado').length;
    return json({ ok: true, testimonios, aprobados, minimo: MIN_PUBLICADOS, enLaWeb: aprobados >= MIN_PUBLICADOS });
  } catch (err) {
    console.error('admin/testimonios GET', err instanceof Error ? err.message : err);
    return json({ ok: false, error: 'No se pudieron cargar los testimonios.' }, 500);
  }
};

const ESTADOS: Record<string, string> = { aprobar: 'aprobado', rechazar: 'rechazado', pendiente: 'pendiente' };

export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isAdmin(cookies)) return json({ ok: false, error: 'No autorizado' }, 401);
  const b = await request.json().catch(() => ({}));
  const estado = ESTADOS[b?.accion];
  if (!estado || !UUID.test(String(b?.id ?? ''))) return json({ ok: false, error: 'Pedido inválido' }, 400);
  try {
    const sql = getSql();
    await ensureTestimonios(sql);
    const r = (await sql`
      update testimonios set estado = ${estado}, revisado_at = now()
       where id = ${b.id} and estado <> 'retirado' returning id
    `) as any[];
    if (!r.length) return json({ ok: false, error: 'Ese testimonio ya no está (el paciente lo retiró).' }, 404);
    return json({ ok: true });
  } catch (err) {
    console.error('admin/testimonios POST', err instanceof Error ? err.message : err);
    return json({ ok: false, error: 'No se pudo guardar.' }, 500);
  }
};
