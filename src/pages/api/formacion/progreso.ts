import type { APIRoute } from 'astro';
import { getSql, ensurePerfil } from '../../../lib/db';
import { cuentaActiva, pacienteActual } from '../../../lib/cuenta';
import { cursosDeFicha, ensureCursos, marcarModulo, vincularInscripcion } from '../../../lib/cursos';
import { productoFormacion } from '../../../data/cursos';

export const prerender = false;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/**
 * POST /api/formacion/progreso { curso, clase, hecho, t? } → marca o desmarca
 * un módulo como hecho. Quién es:
 *  - con `t` (link personal): la ficha de esa compra pagada, que tiene que
 *    incluir el curso;
 *  - sin `t`: la sesión de Mi cuenta, que tiene que tener el curso habilitado.
 * El avance es por ficha: es el mismo en Mi cuenta y en el link personal.
 */
export const POST: APIRoute = async ({ request, cookies }) => {
  const b = (await request.json().catch(() => null)) as any;
  const curso = typeof b?.curso === 'string' ? b.curso : '';
  const clase = typeof b?.clase === 'string' ? b.clase : '';
  if (!curso || !clase || typeof b?.hecho !== 'boolean') return json({ ok: false, error: 'Datos inválidos' }, 400);
  try {
    const sql = getSql();
    await ensureCursos(sql);
    let pacienteId: string | null = null;

    if (typeof b.t === 'string' && b.t) {
      if (!/^[A-Za-z0-9_-]{20,64}$/.test(b.t)) return json({ ok: false, error: 'Link inválido' }, 400);
      const r = (await sql`
        select id, curso_id from inscripciones_cursos where token_acceso = ${b.t} and estado = 'pagada'
      `) as any[];
      if (!r.length || !productoFormacion(r[0].curso_id)?.cursos.some((c) => c.id === curso))
        return json({ ok: false, error: 'No tenés acceso a este curso.' }, 403);
      pacienteId = await vincularInscripcion(sql, r[0].id);
    } else {
      if (!cuentaActiva()) return json({ ok: false, error: 'No disponible' }, 404);
      await ensurePerfil(sql);
      const p = await pacienteActual(sql, cookies);
      if (!p) return json({ ok: false, error: 'Tu sesión venció. Entrá de nuevo a tu cuenta.' }, 401);
      if (!(await cursosDeFicha(sql, p.id)).some((x) => x.curso.id === curso))
        return json({ ok: false, error: 'No tenés acceso a este curso.' }, 403);
      pacienteId = p.id;
    }

    if (!pacienteId) return json({ ok: false, error: 'No se pudo guardar tu avance.' }, 500);
    if (!(await marcarModulo(sql, pacienteId, curso, clase, b.hecho)))
      return json({ ok: false, error: 'Ese módulo no existe.' }, 400);
    return json({ ok: true });
  } catch (err) {
    console.error('formacion/progreso:', err instanceof Error ? err.message : err);
    return json({ ok: false, error: 'No se pudo guardar. Probá de nuevo.' }, 500);
  }
};
