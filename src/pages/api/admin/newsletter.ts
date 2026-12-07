import type { APIRoute } from 'astro';
import { isAdmin } from '../../../lib/admin';
import { getSql, ensureNewsletter } from '../../../lib/db';
import {
  MAX_ENTRADAS,
  baseUrl,
  cupoHoy,
  entradasPublicadas,
  enviarPrueba,
  enviarTanda,
  htmlNewsletter,
  leerFotos,
  normalizarEmail,
  programadoActivo,
  programadosFuturos,
  resendConfigurado,
  topeDiario,
  type EntradaNl,
} from '../../../lib/newsletter';
import { GALERIA, CABECERA_POR_DEFECTO, rutaFoto } from '../../../data/galeria-newsletter';
import { githubConfigurado, guardarEntrada, slugLibre } from '../../../lib/novedades';
import { hoyUY } from '../../../lib/blog';

/** Resumen corto para la nota del blog: el comienzo del texto, sin marcas, cortado en una palabra. */
function resumenDe(t: string) {
  const s = t.replace(/\*+/g, '').replace(/\s+/g, ' ').trim();
  if (s.length <= 200) return s;
  return s.slice(0, 200).replace(/\s+\S*$/, '') + '…';
}

export const prerender = false;

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

const uuidOk = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

async function resumen(sql: any) {
  const [c] = (await sql`
    select count(*) filter (where estado = 'confirmado')::int as confirmados,
           count(*) filter (where estado = 'pendiente')::int as pendientes,
           count(*) filter (where estado = 'baja')::int as bajas
      from newsletter_suscriptores
  `) as any[];
  const envios = (await sql`
    select id, asunto, entradas, total, enviados, created_at, terminado_at, web_slug, programado_slug,
           coalesce(intro, '') <> '' as con_texto
      from newsletter_envios order by created_at desc limit 12
  `) as any[];
  return { ...c, envios, cupoHoy: await cupoHoy(sql), tope: topeDiario() };
}

/** Fecha (Uruguay) de un timestamp, como AAAA-MM-DD. */
const fechaUY = (t: string | Date) => new Date(new Date(t).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);

/**
 * Publica el texto de un newsletter como novedad del blog (commit a GitHub, el
 * deploy la muestra en 1 o 2 minutos). Sin `newsletter: true`: ya salió por
 * mail, el envío automático no la tiene que repetir. Devuelve la dirección.
 */
async function publicarEnWeb(o: { slug: string; asunto: string; intro: string; cabecera: string; fecha: string }) {
  await guardarEntrada(
    { slug: o.slug, titulo: o.asunto, descripcion: resumenDe(o.intro), fecha: o.fecha, autora: 'Ceci', tipo: 'novedad', publicado: true, cuerpo: o.intro, imagen: o.cabecera || undefined },
    null,
    `Novedades: nueva «${o.asunto}» (desde el newsletter, panel)`,
  );
}

const NO_SE_PUBLICO = 'No se pudo publicar en la web. Probá de nuevo en un rato; si sigue, avisale a Sebas.';

// GET /api/admin/newsletter → números de la lista, envíos anteriores y novedades publicadas.
export const GET: APIRoute = async ({ cookies }) => {
  if (!isAdmin(cookies)) return json({ ok: false, error: 'No autorizado' }, 401);
  try {
    const sql = getSql();
    await ensureNewsletter(sql);
    return json({
      ok: true,
      resend: resendConfigurado(),
      pruebaA: process.env.CECI_NOTIF_EMAIL || '',
      entradas: await entradasPublicadas(),
      // Galería de fotos fijas para elegir (miniaturas servidas por este mismo sitio).
      galeria: GALERIA.map((f) => ({ ...f, miniatura: rutaFoto(f.id) })),
      cabeceraPorDefecto: CABECERA_POR_DEFECTO,
      // Entradas que van a salir solas por mail el día de su fecha.
      programados: await programadosFuturos(),
      programadoActivo: programadoActivo(),
      // Se puede publicar el texto también como nota del blog (usa el mismo acceso a GitHub que Novedades).
      publicarWeb: githubConfigurado(),
      // Versión del sitio: si el panel abierto es más viejo, se le pide a Ceci que recargue.
      version: process.env.VERCEL_GIT_COMMIT_SHA || 'local',
      ...(await resumen(sql)),
    });
  } catch (e) {
    console.error('GET /api/admin/newsletter:', e instanceof Error ? e.message : e);
    return json({ ok: false, error: 'No se pudo leer la lista.' }, 500);
  }
};

// POST /api/admin/newsletter
//   (vista / prueba / enviar llevan además fotos: { cabecera, porEntrada: { slug: foto } })
//   { accion: 'vista', entradas, asunto, intro }         → { html }
//   { accion: 'prueba', entradas, asunto, intro, para }  → manda solo a `para`
//   { accion: 'enviar', entradas, asunto, intro }        → crea el envío y manda la tanda de hoy
//   { accion: 'continuar', envioId }                     → manda la tanda de hoy de un envío a medias
//   { accion: 'verEnvio', envioId }                      → { html } del mail tal como salió
//   { accion: 'publicar', envioId }                      → publica en la web el texto de un envío ya mandado
export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isAdmin(cookies)) return json({ ok: false, error: 'No autorizado' }, 401);
  let b: any;
  try {
    b = await request.json();
  } catch {
    return json({ ok: false, error: 'Cuerpo inválido' }, 400);
  }
  const accion = b?.accion;
  const base = baseUrl(request);

  try {
    const sql = getSql();
    await ensureNewsletter(sql);

    if (accion === 'continuar') {
      if (!resendConfigurado()) return json({ ok: false, error: 'Falta configurar RESEND_API_KEY.' }, 503);
      if (!uuidOk(b?.envioId)) return json({ ok: false, error: 'Envío inválido' }, 400);
      const r = await enviarTanda(sql, b.envioId, base);
      return json({ ok: true, ...r, ...(await resumen(sql)) });
    }

    if (accion === 'verEnvio' || accion === 'publicar') {
      if (!uuidOk(b?.envioId)) return json({ ok: false, error: 'Envío inválido' }, 400);
      const env = ((await sql`select * from newsletter_envios where id = ${b.envioId}`) as any[])[0];
      if (!env) return json({ ok: false, error: 'Ese envío ya no existe.' }, 404);
      const slugsEnv: string[] = env.entradas || [];
      const fotosEnv = leerFotos(env.fotos, slugsEnv);

      if (accion === 'verEnvio') {
        const todas = await entradasPublicadas();
        const ents = slugsEnv.map((s) => todas.find((e) => e.slug === s)).filter((e): e is EntradaNl => !!e);
        return json({ ok: true, html: htmlNewsletter({ intro: env.intro, entradas: ents, base, linkBaja: `${base}/newsletter/baja?prueba=1`, fotos: fotosEnv, baseImg: new URL(request.url).origin, webSlug: env.web_slug }) });
      }

      // Publicar en la web un envío que salió solo por mail.
      if (env.web_slug) return json({ ok: false, error: 'Ese newsletter ya está publicado en la web.' }, 409);
      if (!(env.intro || '').trim()) return json({ ok: false, error: 'Ese envío no tiene texto propio para publicar.' }, 400);
      if (!githubConfigurado()) return json({ ok: false, error: 'La publicación en la web no está conectada (falta GITHUB_TOKEN).' }, 503);
      const fecha = fechaUY(env.created_at);
      try {
        const slug = await slugLibre(env.asunto, fecha);
        if (!slug) return json({ ok: false, error: 'Ya hay demasiadas notas con ese título en la web.' }, 409);
        await publicarEnWeb({ slug, asunto: env.asunto, intro: env.intro, cabecera: fotosEnv.cabecera, fecha });
        await sql`update newsletter_envios set web_slug = ${slug} where id = ${env.id}`;
        console.log('newsletter: envío publicado en la web', env.id, slug);
        return json({ ok: true, webSlug: slug, ...(await resumen(sql)) });
      } catch (e) {
        console.error('newsletter: no se pudo publicar en la web:', e instanceof Error ? e.message : e);
        return json({ ok: false, error: NO_SE_PUBLICO }, 502);
      }
    }

    // Armado del mail: el texto de Ceci y, opcional, hasta 3 novedades ya publicadas, en el orden elegido.
    const publicadas = await entradasPublicadas();
    const slugs: string[] = Array.isArray(b?.entradas) ? [...new Set(b.entradas as unknown[])].filter((s): s is string => typeof s === 'string') : [];
    const entradas = slugs.map((s) => publicadas.find((e) => e.slug === s)).filter((e): e is EntradaNl => !!e);
    if (entradas.length !== slugs.length)
      return json({ ok: false, error: 'Alguna de las novedades elegidas ya no está publicada.' }, 400);
    if (entradas.length > MAX_ENTRADAS) return json({ ok: false, error: `Como máximo ${MAX_ENTRADAS} novedades por envío.` }, 400);
    const asunto = typeof b?.asunto === 'string' ? b.asunto.trim().replace(/\s+/g, ' ').slice(0, 120) : '';
    const intro = typeof b?.intro === 'string' ? b.intro.trim().slice(0, 8000) : '';
    if (!asunto) return json({ ok: false, error: 'Falta el asunto.' }, 400);
    if (!entradas.length && !intro) return json({ ok: false, error: 'Escribí el texto del mail o elegí alguna novedad.' }, 400);
    const fotos = leerFotos(b?.fotos, slugs);

    if (accion === 'vista') {
      return json({ ok: true, html: htmlNewsletter({ intro, entradas, base, linkBaja: `${base}/newsletter/baja?prueba=1`, fotos, baseImg: new URL(request.url).origin }) });
    }

    if (!resendConfigurado()) return json({ ok: false, error: 'Falta configurar RESEND_API_KEY.' }, 503);

    if (accion === 'prueba') {
      const para = normalizarEmail(b?.para);
      if (!para) return json({ ok: false, error: 'Revisá el email de la prueba.' }, 400);
      await enviarPrueba({ to: para, asunto, intro, entradas, base, fotos });
      console.log('newsletter: prueba enviada (no se publica ni va a la lista)');
      return json({ ok: true });
    }

    if (accion === 'enviar') {
      const [{ n }] = (await sql`select count(*)::int as n from newsletter_suscriptores where estado = 'confirmado'`) as any[];
      if (!n) return json({ ok: false, error: 'Todavía no hay nadie suscripto.' }, 400);

      // "Publicarlo también en la web": el mismo texto queda como novedad del blog y el mail lleva su link.
      const publicarWeb = b?.publicarWeb === true && !!intro && githubConfigurado();
      const fecha = hoyUY();
      const noSePublico = () => json({ ok: false, error: 'No se pudo publicar en la web, así que el mail no salió. Probá de nuevo, o destildá "Publicarlo también en la web" para mandarlo igual (después lo podés publicar desde Enviados).' }, 502);
      let webSlug: string | null = null;
      if (publicarWeb) {
        try {
          webSlug = await slugLibre(asunto, fecha);
        } catch (e) {
          console.error('newsletter: no se pudo revisar la web:', e instanceof Error ? e.message : e);
          return noSePublico();
        }
        if (!webSlug) return json({ ok: false, error: 'Ya hay demasiadas notas con ese título en la web. Cambiá el asunto.' }, 409);
      }

      const [env] = (await sql`
        insert into newsletter_envios (asunto, intro, entradas, total, fotos, web_slug)
        values (${asunto}, ${intro || null}, ${entradas.map((e) => e.slug)}, ${n}, ${JSON.stringify(fotos)}::jsonb, ${webSlug})
        returning id
      `) as any[];

      if (webSlug) {
        try {
          await publicarEnWeb({ slug: webSlug, asunto, intro, cabecera: fotos.cabecera, fecha });
        } catch (e) {
          // Si la nota no se pudo publicar, no sale el mail: así no queda un link roto.
          await sql`delete from newsletter_envios where id = ${env.id}`;
          console.error('newsletter: no se pudo publicar en la web:', e instanceof Error ? e.message : e);
          return noSePublico();
        }
      }

      const r = await enviarTanda(sql, env.id, base);
      console.log('newsletter: envío', env.id, 'mandados', r.enviados, webSlug ? `publicado en la web: ${webSlug}` : 'solo por mail');
      return json({ ok: true, envioId: env.id, webSlug, ...r, ...(await resumen(sql)) });
    }

    return json({ ok: false, error: 'Acción inválida' }, 400);
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    console.error('POST /api/admin/newsletter:', m);
    return json({ ok: false, error: `No se pudo completar: ${m}` }, 500);
  }
};
