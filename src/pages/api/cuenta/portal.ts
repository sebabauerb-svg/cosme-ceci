import type { APIRoute } from 'astro';
import { getSql, ensurePortal } from '../../../lib/db';
import { pacienteActual } from '../../../lib/cuenta';
import { baseUrl } from '../../../lib/pacientes';
import {
  MAX_CHECKINS_DIA, MAX_MENSAJES_DIA, avisarACeci, checkinValido, checkinsHoy, guardarFotoPaciente, mensajesHoy,
  portalActivo, ultimaSesion, uuidOk,
} from '../../../lib/portal';

export const prerender = false;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/**
 * POST /api/cuenta/portal (la paciente, con su sesión)
 *   { accion: 'consentir', acepto: true }        → acepta guardar check-ins, fotos y mensajes
 *   { accion: 'checkin', nota, reacciones, ... } → check-in de su última sesión → { registro_id }
 *   { accion: 'mensaje', texto, plan_id? }       → mensaje a Ceci → { mensaje_id }
 *   { accion: 'foto', registro_id | mensaje_id, datos, mini } (JPEG en base64)
 * La paciente sale de la cookie, nunca del pedido. Sin consentimiento: 409.
 */
export const POST: APIRoute = async ({ request, cookies }) => {
  if (!portalActivo()) return json({ ok: false, error: 'No disponible' }, 404);
  try {
    const sql = getSql();
    await ensurePortal(sql);
    const p = await pacienteActual(sql, cookies);
    if (!p) return json({ ok: false, error: 'Tu sesión venció. Entrá de nuevo con el link de tu email.' }, 401);
    const b = await request.json().catch(() => ({}));

    if (b?.accion === 'consentir') {
      if (b?.acepto !== true) return json({ ok: false, error: 'Marcá la casilla para continuar.' }, 400);
      // Incluye el registro de piel: el texto que acepta lo cubre.
      await sql`
        update pacientes set portal_consentimiento_at = coalesce(portal_consentimiento_at, now()),
                             registro_consentimiento_at = coalesce(registro_consentimiento_at, now())
         where id = ${p.id}
      `;
      return json({ ok: true });
    }

    const c = (await sql`select portal_consentimiento_at from pacientes where id = ${p.id}`) as any[];
    if (!c[0]?.portal_consentimiento_at)
      return json({ ok: false, error: 'Antes de mandar, aceptá cómo se usan tus datos.' }, 409);
    const base = baseUrl(request);

    if (b?.accion === 'checkin') {
      const r = checkinValido(b);
      if (!r) return json({ ok: false, error: 'Contanos al menos una cosa.' }, 400);
      if ((await checkinsHoy(sql, p.id)) >= MAX_CHECKINS_DIA)
        return json({ ok: false, error: 'Ya mandaste varios hoy. Si es urgente, escribile a Ceci por WhatsApp.' }, 429);
      const ses = await ultimaSesion(sql, p.id);
      const ins = (await sql`
        insert into registros_piel
          (paciente_id, fecha, tipo, reserva_id, nota, reacciones, reacciones_texto, adherencia, adherencia_texto, cambios)
        values (${p.id}, (now() at time zone 'America/Montevideo')::date, 'checkin', ${ses?.id ?? null}, ${r.nota},
                ${r.reacciones}, ${r.reacciones_texto || null}, ${r.adherencia}, ${r.adherencia_texto || null}, ${r.cambios || null})
        returning id
      `) as any[];
      await avisarACeci(sql, base, p, 'checkin');
      return json({ ok: true, registro_id: String(ins[0].id) });
    }

    if (b?.accion === 'mensaje') {
      const texto = typeof b?.texto === 'string' ? b.texto.trim().slice(0, 2000) : '';
      if (!texto) return json({ ok: false, error: 'Escribí tu mensaje.' }, 400);
      if ((await mensajesHoy(sql, p.id)) >= MAX_MENSAJES_DIA)
        return json({ ok: false, error: 'Llegaste al tope de mensajes por hoy. Si es urgente, escribile a Ceci por WhatsApp.' }, 429);
      // El plan tiene que ser suyo; si no, va sin "sobre qué".
      const planId = uuidOk(b?.plan_id)
        ? (((await sql`select id from planes where id = ${b.plan_id} and paciente_id = ${p.id}`) as any[])[0]?.id ?? null)
        : null;
      const ins = (await sql`
        insert into mensajes_paciente (paciente_id, autor, texto, plan_id)
        values (${p.id}, 'paciente', ${texto}, ${planId})
        returning id
      `) as any[];
      await avisarACeci(sql, base, p, 'mensaje');
      return json({ ok: true, mensaje_id: String(ins[0].id) });
    }

    if (b?.accion === 'foto') {
      const destino = uuidOk(b?.registro_id) ? { registro_id: b.registro_id as string }
        : uuidOk(b?.mensaje_id) ? { mensaje_id: b.mensaje_id as string } : null;
      if (!destino) return json({ ok: false, error: 'Pedido inválido' }, 400);
      const r = await guardarFotoPaciente(sql, p.id, destino, b?.datos, b?.mini);
      if ('error' in r) return json({ ok: false, error: r.error }, r.status);
      return json({ ok: true, foto_id: r.id });
    }

    return json({ ok: false, error: 'Acción inválida' }, 400);
  } catch (err) {
    console.error('cuenta/portal', err instanceof Error ? err.message : err);
    return json({ ok: false, error: 'No pudimos guardar. Probá de nuevo.' }, 500);
  }
};
