import type { APIRoute } from 'astro';
import { getSql, ensurePerfil } from '../../../lib/db';
import { datosValidos, pacienteActual, perfilActivo } from '../../../lib/cuenta';
import { normTel } from '../../../lib/pacientes';

export const prerender = false;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/**
 * POST /api/cuenta/datos { nombre, apellido, telefono }
 * La paciente completa o corrige su nombre, apellido y celular. Van directo a
 * su ficha (pacientes.nombre = "Nombre Apellido", telefono y tel_norm), así Ceci
 * los ve en el panel. El email no se cambia acá: es con el que entra.
 * Si ese celular ya está en OTRA ficha, no se guarda: dos fichas de la misma
 * persona las unifica Ceci (regla del panel: una persona, una ficha).
 */
export const POST: APIRoute = async ({ request, cookies }) => {
  if (!perfilActivo()) return json({ ok: false, error: 'No disponible' }, 404);
  try {
    const sql = getSql();
    await ensurePerfil(sql);
    const p = await pacienteActual(sql, cookies);
    if (!p) return json({ ok: false, error: 'Tu sesión venció. Entrá de nuevo con el link de tu email.' }, 401);
    const v = datosValidos(await request.json().catch(() => ({})));
    if (!v.ok) return json({ ok: false, error: v.error, campo: v.campo }, 400);
    const tn = normTel(v.telefono);
    if (!tn) return json({ ok: false, error: 'Revisá tu celular: por ejemplo 099 123 456.', campo: 'telefono' }, 400);
    const otra = (await sql`select 1 from pacientes where tel_norm = ${tn} and id <> ${p.id} limit 1`) as any[];
    if (otra.length)
      return json({ ok: false, campo: 'telefono', error: 'Ese celular ya figura en otra ficha. Escribile a Ceci por WhatsApp y lo unifica.' }, 409);
    await sql`
      update pacientes set nombre = ${`${v.nombre} ${v.apellido}`}, telefono = ${v.telefono}, tel_norm = ${tn},
             datos_at = now(), updated_at = now()
       where id = ${p.id}
    `;
    return json({ ok: true });
  } catch (err) {
    console.error('cuenta/datos', err instanceof Error ? err.message : err);
    return json({ ok: false, error: 'No pudimos guardar. Probá de nuevo.' }, 500);
  }
};
