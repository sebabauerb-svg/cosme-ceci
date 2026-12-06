import type { APIRoute } from 'astro';
import { getSql, ensureNewsletter } from '../../../lib/db';
import { enviarProgramados, programadoActivo, resendConfigurado } from '../../../lib/newsletter';

export const prerender = false;

/**
 * GET /api/cron/newsletter — lo llama el cron de Vercel todos los días a las
 * 13:00 UTC (10:00 en Uruguay), ver vercel.json.
 *
 * Manda por mail las entradas del blog marcadas con `newsletter: true` el día
 * de su fecha (src/lib/newsletter.ts → enviarProgramados), y continúa los
 * envíos automáticos que quedaron a medias por el tope diario.
 *
 * Arranca APAGADO: solo corre con NEWSLETTER_PROGRAMADO_ACTIVO prendida y solo
 * en producción (los previews tienen una copia de la base con suscriptas
 * reales). Misma seguridad que los otros crons: `Authorization: Bearer
 * $CRON_SECRET`, y en producción sin secret no corre.
 */
export const GET: APIRoute = async ({ request }) => {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    if (request.headers.get('authorization') !== `Bearer ${secret}`) {
      return new Response('no autorizado', { status: 401 });
    }
  } else if (import.meta.env.PROD) {
    console.error('cron newsletter: CRON_SECRET sin configurar — no se ejecuta');
    return new Response('secret no configurado', { status: 401 });
  }
  if (!programadoActivo()) return Response.json({ ok: true, activo: false });
  if (process.env.VERCEL_ENV !== 'production') return Response.json({ ok: true, activo: false, motivo: 'solo corre en producción' });
  if (!resendConfigurado()) return Response.json({ ok: false, error: 'Falta RESEND_API_KEY' }, { status: 503 });

  try {
    const sql = getSql();
    await ensureNewsletter(sql);
    // Siempre el dominio público: los links del mail no pueden apuntar a un deploy.
    const base = (process.env.PUBLIC_SITE_URL || 'https://cgcosmetologiamedica.com').replace(/\/+$/, '');
    const hechos = await enviarProgramados(sql, base);
    if (hechos.length) console.log('cron newsletter:', JSON.stringify(hechos));
    return Response.json({ ok: true, activo: true, hechos });
  } catch (e) {
    console.error('cron newsletter:', e instanceof Error ? e.message : e);
    return Response.json({ ok: false, error: 'El envío programado falló' }, { status: 500 });
  }
};
