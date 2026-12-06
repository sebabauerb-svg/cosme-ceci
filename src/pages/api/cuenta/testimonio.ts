import type { APIRoute } from 'astro';
import { getSql, ensurePerfil } from '../../../lib/db';
import { pacienteActual, perfilActivo } from '../../../lib/cuenta';
import { ensureTestimonios, testimonioDe, testimonioValido } from '../../../lib/testimonios';

export const prerender = false;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/**
 * POST /api/cuenta/testimonio
 *   { accion: 'enviar', texto, firma, ciudad, autorizo: true } → queda pendiente de Ceci
 *   { accion: 'retirar' }                                     → lo saca (también de la web)
 * Nada se publica solo: Ceci aprueba cada uno en el panel (src/lib/testimonios.ts).
 * Uno vigente por paciente: para cambiarlo, lo retira y manda otro.
 */
export const POST: APIRoute = async ({ request, cookies }) => {
  if (!perfilActivo()) return json({ ok: false, error: 'No disponible' }, 404);
  try {
    const sql = getSql();
    await ensurePerfil(sql);
    await ensureTestimonios(sql);
    const p = await pacienteActual(sql, cookies);
    if (!p) return json({ ok: false, error: 'Tu sesión venció. Entrá de nuevo con el link de tu email.' }, 401);
    const b = await request.json().catch(() => ({}));

    if (b?.accion === 'retirar') {
      await sql`update testimonios set estado = 'retirado', revisado_at = now() where paciente_id = ${p.id} and estado <> 'retirado'`;
      return json({ ok: true });
    }
    if (b?.accion === 'enviar') {
      const v = testimonioValido(b);
      if (!v.ok) return json({ ok: false, error: v.error }, 400);
      if (await testimonioDe(sql, p.id))
        return json({ ok: false, error: 'Ya nos contaste tu experiencia. Si querés cambiarla, primero retirá la anterior.' }, 409);
      // Solo quien ya se atendió puede opinar de la atención.
      const atendida = (await sql`
        select 1 from reservas where paciente_id = ${p.id} and estado = 'confirmada' and fecha is not null and fecha <= current_date limit 1
      `) as any[];
      if (!atendida.length) return json({ ok: false, error: 'Vas a poder contar tu experiencia después de tu primera consulta.' }, 403);
      await sql`
        insert into testimonios (paciente_id, texto, firma, ciudad) values (${p.id}, ${v.texto}, ${v.firma}, ${v.ciudad})
      `;
      return json({ ok: true });
    }
    return json({ ok: false, error: 'Acción inválida' }, 400);
  } catch (err) {
    console.error('cuenta/testimonio', err instanceof Error ? err.message : err);
    return json({ ok: false, error: 'No pudimos guardar. Probá de nuevo.' }, 500);
  }
};
