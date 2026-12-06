import type { APIRoute } from 'astro';
import { getSql, ensurePerfil, ensureGestion } from '../../../lib/db';
import { pacienteActual, perfilActivo } from '../../../lib/cuenta';
import { cancelarPorPaciente } from '../../../lib/cancelar';
import { uuidOk } from '../../../lib/portal';

export const prerender = false;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** POST /api/cuenta/cancelar { id } → el paciente cancela su turno (reglas en src/lib/cancelar.ts). */
export const POST: APIRoute = async ({ request, cookies }) => {
  if (!perfilActivo()) return json({ ok: false, error: 'No disponible' }, 404);
  try {
    const sql = getSql();
    await ensurePerfil(sql);
    await ensureGestion(sql);
    const p = await pacienteActual(sql, cookies);
    if (!p) return json({ ok: false, error: 'Tu sesión venció. Entrá de nuevo con el link de tu email.' }, 401);
    const b = await request.json().catch(() => ({}));
    if (!uuidOk(b?.id)) return json({ ok: false, error: 'Turno inválido.' }, 400);
    const r = await cancelarPorPaciente(sql, { reservaId: b.id, pacienteId: p.id });
    if (!r.ok) return json({ ok: false, error: r.error }, r.status);
    return json({ ok: true, prueba: r.prueba, credito: r.credito });
  } catch (err) {
    console.error('cuenta/cancelar', err instanceof Error ? err.message : err);
    return json({ ok: false, error: 'No pudimos cancelar. Probá de nuevo o escribile a Ceci.' }, 500);
  }
};
