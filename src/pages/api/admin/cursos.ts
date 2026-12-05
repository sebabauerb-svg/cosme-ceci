import type { APIRoute } from 'astro';
import { isAdmin } from '../../../lib/admin';
import { getSql } from '../../../lib/db';
import { ensureCursos } from '../../../lib/cursos';
import { cursoPorId, idYoutube } from '../../../data/cursos';

export const prerender = false;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const MAX_TEXTO = 60_000;

// POST /api/admin/cursos
//  { curso, clase, texto, video }    → guarda la lectura y el video de un módulo.
//  { curso, clase, restaurar: true } → vuelve al borrador inicial (borra lo cargado).
export const POST: APIRoute = async ({ cookies, request }) => {
  if (!isAdmin(cookies)) return json({ ok: false, error: 'No autorizado' }, 401);
  const b = (await request.json().catch(() => null)) as any;
  const curso = cursoPorId(b?.curso);
  if (!curso || !curso.clases.some((c) => c.id === b?.clase)) return json({ ok: false, error: 'Módulo inválido' }, 400);
  try {
    const sql = getSql();
    await ensureCursos(sql);
    if (b.restaurar === true) {
      await sql`delete from contenido_cursos where curso_id = ${curso.id} and clase_id = ${b.clase}`;
      return json({ ok: true });
    }
    const texto = typeof b.texto === 'string' ? b.texto.replace(/\r\n?/g, '\n').trim() : '';
    if (texto.length > MAX_TEXTO) return json({ ok: false, error: 'El texto es demasiado largo.' }, 400);
    const videoIn = typeof b.video === 'string' ? b.video.trim() : '';
    if (videoIn && !idYoutube(videoIn))
      return json({ ok: false, error: 'El link del video no es de YouTube. Copiá el link de "Compartir" del video.' }, 400);
    const video = videoIn || null;
    await sql`
      insert into contenido_cursos (curso_id, clase_id, texto, video_url, updated_at)
      values (${curso.id}, ${b.clase}, ${texto}, ${video}, now())
      on conflict (curso_id, clase_id) do update
        set texto = excluded.texto, video_url = excluded.video_url, updated_at = now()
    `;
    return json({ ok: true, editado_at: new Date().toISOString() });
  } catch (err) {
    console.error('POST /api/admin/cursos:', err instanceof Error ? err.message : err);
    return json({ ok: false, error: 'No se pudo guardar.' }, 500);
  }
};
