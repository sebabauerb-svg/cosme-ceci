import type { APIRoute } from 'astro';
import { getSql, ensureConfirmacion, ensureGoogleEventId, ensureGestion, ensureCompras } from '../../../lib/db';
import { isAdmin } from '../../../lib/admin';
import { crearEventoReserva } from '../../../lib/calendar';
import { notificarReservaConfirmada, notificarCompraConfirmada } from '../../../lib/email';
import { formatMonto, PAQUETE_ID, esProductoPaquete, esProductoSesion, sesionesDePaquete } from '../../../lib/compras';
import { planDesdePaquetePagado } from '../../../lib/compras-plan';
import { confirmarSesionesDelGrupo, sesionesDelGrupo, eventosDelGrupo } from '../../../lib/grupo-sesiones';
import { SENA_UYU } from '../../../lib/precios';
import { sedeConDireccion } from '../../../data/sedes';
import { linkAutogestion, fechaLarga } from '../../../lib/reprogramar';
import { enviarWhatsApp } from '../../../lib/whatsapp';

export const prerender = false;

const NOMBRE_MODALIDAD: Record<string, string> = {
  presencial: 'Consulta Presencial',
  virtual: 'Consulta Virtual',
  'skincare-inteligente': 'Asesoramiento Skincare Inteligente',
  sesion: 'Sesión de tratamiento',
  club: 'Club de las Estaciones',
  'club-premium': 'Club de las Estaciones Premium',
  manual: 'Reserva manual',
};

function labelFecha(iso?: string | null) {
  if (!iso) return null;
  try {
    return new Date(iso + 'T12:00:00Z').toLocaleDateString('es-UY', {
      weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
    });
  } catch { return iso; }
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

// POST /api/admin/reserva-confirmar  { id, monto_cobrado?, pagado? }
// Ceci confirma una reserva 'a_confirmar' desde el panel: queda 'confirmada'
// (cupo firme, igual que un pago online), registra el cobro (monto + pagado sí/no)
// y crea el evento en su Google Calendar.
export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isAdmin(cookies)) return json({ ok: false, error: 'No autorizado' }, 401);
  let body: any;
  try { body = await request.json(); } catch { return json({ ok: false, error: 'Cuerpo inválido' }, 400); }
  const id = typeof body?.id === 'string' ? body.id : '';
  if (!id) return json({ ok: false, error: 'Falta id' }, 400);
  const montoCobrado = body?.monto_cobrado == null || body.monto_cobrado === '' ? null : Number(body.monto_cobrado);
  if (montoCobrado != null && (!Number.isFinite(montoCobrado) || montoCobrado < 0 || montoCobrado > 1_000_000))
    return json({ ok: false, error: 'Monto inválido' }, 400);
  const pagado = body?.pagado === true ? true : body?.pagado === false ? false : null;

  try {
    const sql = getSql();
    await ensureConfirmacion(sql);
    await ensureGoogleEventId(sql);
    await ensureGestion(sql);
    await ensureCompras(sql);

    // Compra (Club o paquete) pagada por transferencia: lo cobrado es el total,
    // no una seña. Va por su propio camino (sin calendario ni plantilla de turno).
    const compra = (await sql`
      select producto, producto_nombre, moneda, monto_esperado from reservas
       where id = ${id} and estado = 'a_confirmar' and producto is not null
         and producto not like 'sesion:%' and fecha is null
    `) as any[];
    // (La sesión completa por transferencia es un turno: sigue el camino normal,
    // con calendario; lo cobrado es el total y queda en sena_pagada.)
    if (compra.length) {
      const c = compra[0];
      const monto = pagado ? (montoCobrado ?? (c.monto_esperado != null ? Number(c.monto_esperado) : null)) : montoCobrado;
      const updC = (await sql`
        update reservas
           set estado = 'confirmada', expira_at = null,
               monto_cobrado = ${monto}, pagado = ${pagado},
               forma_pago = ${pagado ? 'transferencia' : null},
               pagado_at = ${pagado ? new Date().toISOString() : null}
         where id = ${id} and estado = 'a_confirmar'
         returning nombre, telefono, email
      `) as any[];
      if (!updC.length)
        return json({ ok: false, error: 'Esa compra ya no está a confirmar (quizá venció o ya se resolvió).' }, 409);
      const d = updC[0];
      // Paquete con la transferencia vista → plan con sus sesiones en la ficha.
      if (pagado) await planDesdePaquetePagado(sql, id, 'transferencia');
      if (pagado) {
        void notificarCompraConfirmada({
          producto: c.producto_nombre ?? c.producto,
          nombre: d.nombre,
          telefono: d.telefono,
          email: d.email,
          monto: formatMonto(monto ?? 0, c.moneda),
          via: 'transferencia',
          esPaquete: String(c.producto).startsWith(PAQUETE_ID),
        });
      }
      // Sin WhatsApp automático: la plantilla "confirmado" es de turnos con día y
      // hora. El panel ofrece el botón manual.
      return json({
        ok: true,
        waEnviado: false,
        reserva: { nombre: d.nombre, telefono: d.telefono, modalidad: c.producto_nombre ?? c.producto, sede: null, fechaLabel: null, hora: null, compra: true },
      });
    }

    const upd = (await sql`
      update reservas
         set estado = 'confirmada', expira_at = null,
             monto_cobrado = case when forma_pago = 'credito' then sena_pagada else ${montoCobrado}::numeric end,
             pagado = case when forma_pago = 'credito' then true else ${pagado}::boolean end,
             -- Si Ceci marcó que ya pagó, eso es la seña (por transferencia,
             -- que es el único camino sin MercadoPago que llega acá).
             -- Sin monto anotado, vale la seña que se pidió al reservar (puede
             -- ser la propia del tratamiento), o la general.
             -- Con seña a favor (forma_pago 'credito', src/lib/creditos.ts) la
             -- seña ya está cubierta: no se toca.
             sena_pagada = case when forma_pago = 'credito' then sena_pagada
                                when coalesce(${pagado}::boolean, false) then coalesce(${montoCobrado}::numeric, precio_uyu, ${SENA_UYU}) else null end,
             forma_pago = case when forma_pago = 'credito' then 'credito' else ${pagado ? 'transferencia' : null} end
       where id = ${id} and estado = 'a_confirmar'
       returning modalidad, sede_id, fecha::text as fecha, to_char(hora,'HH24:MI') as hora,
                 nombre, telefono, email, duracion_min, token_gestion, sena_pagada,
                 producto, producto_nombre, forma_pago
    `) as any[];
    if (!upd.length)
      return json({ ok: false, error: 'Esa reserva ya no está a confirmar (quizá venció o ya se resolvió).' }, 409);

    const d = upd[0];
    // Tratamiento completo: se confirman también las sesiones 2..N que agendó.
    // Con la transferencia vista → plan con todas las sesiones. Nunca traba.
    const esPaq = esProductoPaquete(d.producto);
    const grupo = esPaq
      ? await confirmarSesionesDelGrupo(sql, id, { pagado: !!pagado, formaPago: pagado ? 'transferencia' : null })
      : null;
    if (pagado && esPaq) await planDesdePaquetePagado(sql, id, 'transferencia');
    let sedeNombre: string | null = null;
    if (d.sede_id) {
      const r = (await sql`select nombre from sedes where id = ${d.sede_id} limit 1`) as any[];
      sedeNombre = r[0]?.nombre ?? null;
    }
    const nombreModalidad = NOMBRE_MODALIDAD[d.modalidad] ?? d.modalidad;

    // Aviso por email (confirmada por Ceci, sin pago online). Fire-and-forget.
    void notificarReservaConfirmada(
      {
        modalidad: nombreModalidad,
        sede: sedeNombre,
        fechaLabel: labelFecha(d.fecha),
        hora: d.hora,
        nombre: d.nombre,
        telefono: d.telefono,
        email: d.email,
        // Solo hablamos de seña abonada si Ceci marcó que ya pagó: puede
        // confirmar un turno sin haber visto el pago todavía.
        // Con seña a favor, la seña ya está cubierta aunque Ceci no tilde "ya pagó".
        sena: (pagado || d.forma_pago === 'credito') && d.sena_pagada != null ? Number(d.sena_pagada) : null,
        // Sesión o tratamiento completo por transferencia: no es una seña.
        pagoTotal: !!pagado && (esProductoSesion(d.producto) || esProductoPaquete(d.producto)),
        paquete: esPaq
          ? {
              nombre: String(d.producto_nombre ?? 'Tratamiento completo'),
              sesiones: sesionesDePaquete(d.producto),
              abonado: !!pagado,
              monto: pagado && d.sena_pagada != null ? Number(d.sena_pagada) : null,
              fechas: (await sesionesDelGrupo(sql, id)).map((s) => ({
                fechaLabel: labelFecha(s.fecha),
                hora: s.hora,
                link: linkAutogestion(s.token_gestion),
              })),
            }
          : null,
        linkCambio: linkAutogestion(d.token_gestion),
      },
      { online: false }
    );

    // WhatsApp automático a la paciente (si está activo). Se espera: el panel
    // muestra si salió, y si no, ofrece el botón manual.
    const wa = await enviarWhatsApp('confirmado', d.telefono, {
      nombre: d.nombre,
      servicio: nombreModalidad,
      fechaLarga: fechaLarga(d.fecha),
      hora: d.hora,
      sede: sedeNombre,
      token: d.token_gestion,
    });

    // Evento en el Google Calendar de Ceci (solo turnos con fecha/hora).
    if (d.fecha && d.hora) {
      const duracionMin = d.duracion_min != null ? Number(d.duracion_min) : sedeNombre === 'Montevideo' ? 45 : 30;
      const ev = await crearEventoReserva({
        resumen: `${nombreModalidad} — ${d.nombre}`,
        descripcion: [
          `Servicio: ${nombreModalidad}`,
          sedeNombre ? `Sede: ${sedeConDireccion(sedeNombre)}` : 'Online',
          `Cliente: ${d.nombre}`,
          `WhatsApp: ${d.telefono}`,
          d.email ? `Email: ${d.email}` : '',
        ].filter(Boolean).join('\n'),
        fecha: d.fecha,
        hora: d.hora,
        duracionMin,
      });
      if (ev.ok && ev.eventId) {
        try { await sql`update reservas set google_event_id = ${ev.eventId} where id = ${id}`; }
        catch (e) { console.error('No se pudo guardar google_event_id:', e instanceof Error ? e.message : e); }
      }
      if (grupo?.confirmadas.length) {
        await eventosDelGrupo(sql, grupo.confirmadas, {
          servicio: nombreModalidad,
          nombre: d.nombre,
          telefono: d.telefono,
          email: d.email,
          sede: sedeNombre,
          total: sesionesDePaquete(d.producto),
        });
      }
    }
    // Devolvemos el detalle para que el panel arme el WhatsApp de confirmación
    // a la paciente (además del email automático que ya salió).
    return json({
      ok: true,
      waEnviado: wa.ok,
      reserva: {
        nombre: d.nombre,
        telefono: d.telefono,
        modalidad: nombreModalidad,
        sede: sedeNombre,
        fechaLabel: labelFecha(d.fecha),
        hora: d.hora,
      },
    });
  } catch (e) {
    console.error('POST /api/admin/reserva-confirmar:', e instanceof Error ? e.message : e);
    return json({ ok: false, error: 'No se pudo confirmar la reserva.' }, 500);
  }
};
