import type { APIRoute } from 'astro';
import { getSql, ensurePortal } from '../../../lib/db';
import { isAdmin } from '../../../lib/admin';
import { baseUrl } from '../../../lib/pacientes';
import { avisarRespuesta, avisosPortalActivos, mensajesDe, pendientesPortal, portalActivo, uuidOk } from '../../../lib/portal';

export const prerender = false;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/**
 * Portal de pacientes, lado de Ceci.
 * GET /api/admin/portal?pendientes=1 → lo que espera respuesta (bloque de Hoy)
 * GET /api/admin/portal?id=<ficha>   → la conversación con esa paciente
 */
export const GET: APIRoute = async ({ url, cookies }) => {
  if (!isAdmin(cookies)) return json({ ok: false, error: 'No autorizado' }, 401);
  try {
    const sql = getSql();
    await ensurePortal(sql);
    if (url.searchParams.get('pendientes')) {
      return json({ ok: true, activo: portalActivo(), pendientes: await pendientesPortal(sql) });
    }
    const id = url.searchParams.get('id');
    if (!uuidOk(id)) return json({ ok: false, error: 'Ficha inválida' }, 400);
    const f = (await sql`
      select portal_consentimiento_at::text as consentimiento, email is not null and email <> '' as tiene_email
        from pacientes where id = ${id}
    `) as any[];
    if (!f.length) return json({ ok: false, error: 'No existe esa ficha' }, 404);
    return json({ ok: true, activo: portalActivo(), avisos: avisosPortalActivos(), ...f[0], mensajes: await mensajesDe(sql, id) });
  } catch (err) {
    console.error('admin/portal GET', err instanceof Error ? err.message : err);
    return json({ ok: false, error: 'No se pudieron cargar los mensajes.' }, 500);
  }
};

/**
 * POST /api/admin/portal
 *   { accion: 'responder', id, texto }          → respuesta de Ceci (la ve ella)
 *   { accion: 'leido', id }                     → mensajes de ella leídos, sin responder
 *   { accion: 'visto', id }                     → sus registros y check-ins vistos
 *   { accion: 'borrar-mensaje', id, mensaje_id }
 *   { accion: 'borrar-foto', id, foto_id }      → solo fotos que mandó ella
 */
export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isAdmin(cookies)) return json({ ok: false, error: 'No autorizado' }, 401);
  const b = await request.json().catch(() => ({}));
  if (!uuidOk(b?.id)) return json({ ok: false, error: 'Ficha inválida' }, 400);
  const id = b.id as string;
  try {
    const sql = getSql();
    await ensurePortal(sql);
    const existe = (await sql`select 1 from pacientes where id = ${id}`) as any[];
    if (!existe.length) return json({ ok: false, error: 'No existe esa ficha' }, 404);

    if (b.accion === 'responder') {
      if (!portalActivo()) return json({ ok: false, error: 'Los mensajes todavía están apagados (PORTAL_MENSAJES_ACTIVO).' }, 409);
      const texto = typeof b.texto === 'string' ? b.texto.trim().slice(0, 4000) : '';
      if (!texto) return json({ ok: false, error: 'Escribí la respuesta.' }, 400);
      // Responde sobre el mismo tratamiento que su último mensaje.
      await sql`
        insert into mensajes_paciente (paciente_id, autor, texto, plan_id)
        values (${id}, 'ceci', ${texto},
                (select plan_id from mensajes_paciente where paciente_id = ${id} and autor = 'paciente'
                  order by created_at desc limit 1))
      `;
      await sql`update mensajes_paciente set leido_at = now() where paciente_id = ${id} and autor = 'paciente' and leido_at is null`;
      const aviso = await avisarRespuesta(sql, baseUrl(request), id);
      return json({ ok: true, aviso });
    }
    if (b.accion === 'leido') {
      await sql`update mensajes_paciente set leido_at = now() where paciente_id = ${id} and autor = 'paciente' and leido_at is null`;
      return json({ ok: true });
    }
    if (b.accion === 'visto') {
      await sql`update registros_piel set visto_at = now() where paciente_id = ${id} and visto_at is null`;
      return json({ ok: true });
    }
    if (b.accion === 'borrar-mensaje') {
      if (!uuidOk(b.mensaje_id)) return json({ ok: false, error: 'Mensaje inválido' }, 400);
      await sql`delete from mensajes_paciente where id = ${b.mensaje_id} and paciente_id = ${id}`;
      return json({ ok: true });
    }
    if (b.accion === 'borrar-foto') {
      if (!uuidOk(b.foto_id)) return json({ ok: false, error: 'Foto inválida' }, 400);
      await sql`delete from fotos where id = ${b.foto_id} and paciente_id = ${id} and origen = 'paciente'`;
      return json({ ok: true });
    }
    return json({ ok: false, error: 'Acción inválida' }, 400);
  } catch (err) {
    console.error('admin/portal POST', err instanceof Error ? err.message : err);
    return json({ ok: false, error: 'No se pudo completar. Probá de nuevo.' }, 500);
  }
};
