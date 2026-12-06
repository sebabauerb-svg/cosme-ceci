import type { APIRoute } from 'astro';
import { entradasDeEstosDias, paginaPublicada } from '../../../lib/newsletter';

export const prerender = false;

/**
 * GET /api/cron/publicar-programadas — lo llama el cron de Vercel todos los
 * días a las 12:00 UTC (09:00 en Uruguay), ver vercel.json.
 *
 * El blog es estático: una entrada con fecha futura no se genera hasta que el
 * sitio se vuelve a publicar ese día. Este cron mira las entradas cuya fecha
 * ya llegó (hoy y los últimos días) y, si alguna todavía no está en la web,
 * dispara un deploy con el Deploy Hook de Vercel (DEPLOY_HOOK_URL). Si todas
 * están, no hace nada, así que correr de más no molesta.
 *
 * No manda nada a nadie; el mail sale una hora después por /api/cron/newsletter.
 */
export const GET: APIRoute = async ({ request }) => {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    if (request.headers.get('authorization') !== `Bearer ${secret}`) {
      return new Response('no autorizado', { status: 401 });
    }
  } else if (import.meta.env.PROD) {
    console.error('cron publicar-programadas: CRON_SECRET sin configurar — no se ejecuta');
    return new Response('secret no configurado', { status: 401 });
  }
  if (process.env.VERCEL_ENV !== 'production') return Response.json({ ok: true, motivo: 'solo corre en producción' });

  try {
    const base = (process.env.PUBLIC_SITE_URL || 'https://cgcosmetologiamedica.com').replace(/\/+$/, '');
    const faltan: string[] = [];
    for (const e of await entradasDeEstosDias()) {
      if (!(await paginaPublicada(base, e.id))) faltan.push(e.id);
    }
    if (!faltan.length) return Response.json({ ok: true, faltan: 0 });

    const hook = process.env.DEPLOY_HOOK_URL;
    if (!hook) {
      console.error('cron publicar-programadas: falta DEPLOY_HOOK_URL; sin publicar:', faltan.join(', '));
      return Response.json({ ok: false, error: 'Falta DEPLOY_HOOK_URL', faltan }, { status: 503 });
    }
    const res = await fetch(hook, { method: 'POST' });
    console.log('cron publicar-programadas: deploy pedido por', faltan.join(', '), '→', res.status);
    return Response.json({ ok: res.ok, faltan, deploy: res.status }, { status: res.ok ? 200 : 502 });
  } catch (e) {
    console.error('cron publicar-programadas:', e instanceof Error ? e.message : e);
    return Response.json({ ok: false, error: 'No se pudo revisar las entradas programadas' }, { status: 500 });
  }
};
