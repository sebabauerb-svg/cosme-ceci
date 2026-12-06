import type { APIRoute } from 'astro';
import { getSql, ensurePerfil } from '../../../lib/db';
import { pacienteActual, cuentaActiva, perfilActivo, PACIENTE_COOKIE } from '../../../lib/cuenta';
import { creditosDisponibles, ensureCreditos } from '../../../lib/creditos';

export const prerender = false;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** GET /api/cuenta/yo → nombre, email, WhatsApp y seña a favor, para /reservar. */
export const GET: APIRoute = async ({ cookies }) => {
  if (!cuentaActiva() || !cookies.get(PACIENTE_COOKIE)) return json({ ok: false }, 404);
  try {
    const sql = getSql();
    await ensurePerfil(sql);
    const p = await pacienteActual(sql, cookies);
    if (!p) return json({ ok: false }, 401);
    // Seña a favor (la mayor disponible: se usa una por reserva).
    let credito = 0;
    if (perfilActivo()) {
      try {
        await ensureCreditos(sql);
        credito = Math.max(0, ...(await creditosDisponibles(sql, p.id)).map((c) => c.monto));
      } catch { /* sin seña a favor */ }
    }
    return json({ ok: true, nombre: p.nombre, email: p.email ?? '', telefono: p.telefono ?? '', credito });
  } catch {
    return json({ ok: false }, 500);
  }
};
