import type { APIRoute } from 'astro';
import { getSql, ensurePortal } from '../../../lib/db';
import { pacienteActual } from '../../../lib/cuenta';
import { portalActivo, uuidOk } from '../../../lib/portal';

export const prerender = false;

/**
 * GET /api/cuenta/foto?id=<foto>&t=mini → una foto que mandó la paciente.
 * Solo la dueña, con su sesión, y solo las que mandó ella (origen 'paciente'):
 * las fotos que saca Ceci en la consulta no se muestran en Mi cuenta.
 * Cualquier otra cosa da 404 (no se distingue "no existe" de "no es tuya").
 */
export const GET: APIRoute = async ({ url, cookies }) => {
  if (!portalActivo()) return new Response('No disponible', { status: 404 });
  const id = url.searchParams.get('id');
  if (!uuidOk(id)) return new Response('No existe', { status: 404 });
  const mini = url.searchParams.get('t') === 'mini';
  try {
    const sql = getSql();
    await ensurePortal(sql);
    const p = await pacienteActual(sql, cookies);
    if (!p) return new Response('No autorizado', { status: 401 });
    const r = (mini
      ? await sql`select mime, encode(mini, 'base64') as b from fotos where id = ${id} and paciente_id = ${p.id} and origen = 'paciente'`
      : await sql`select mime, encode(datos, 'base64') as b from fotos where id = ${id} and paciente_id = ${p.id} and origen = 'paciente'`) as any[];
    if (!r.length) return new Response('No existe', { status: 404 });
    return new Response(Buffer.from(r[0].b, 'base64'), {
      headers: { 'content-type': r[0].mime, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' },
    });
  } catch (e) {
    console.error('GET /api/cuenta/foto:', e instanceof Error ? e.message : e);
    return new Response('Error', { status: 500 });
  }
};
