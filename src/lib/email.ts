/**
 * Envío de emails vía Resend (https://resend.com).
 * Si no está configurado RESEND_API_KEY, no hace nada (no rompe la reserva).
 * Variables: RESEND_API_KEY, RESEND_FROM (remitente), CECI_NOTIF_EMAIL (a dónde le llega a Ceci).
 */

import {
  CONCEPTO_PREFIJO,
  POLITICA_CANCELACION,
  anticipacionH,
  filasTransferencia,
  hayDatosTransferencia,
} from '../data/pago';
import { sedeConDireccion } from '../data/sedes';
import { site } from '../data/site';

const FROM_DEFAULT = 'Cecilia Gutiérrez · Cosmetología Médica <onboarding@resend.dev>';

/** Remitente de todos los mails (también lo usa el newsletter). */
export const remitente = () => process.env.RESEND_FROM || FROM_DEFAULT;

async function enviar(to: string, subject: string, html: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key || !to) return false;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: remitente(),
      to,
      subject,
      html,
    }),
  });
  if (!res.ok) console.error(`Resend ${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`);
  return res.ok;
}

type Datos = {
  modalidad: string;
  sede?: string | null;
  fechaLabel?: string | null;
  hora?: string | null;
  nombre: string;
  telefono: string;
  email?: string | null;
  /** true si la clienta fue redirigida al checkout de MercadoPago */
  pagoOnline?: boolean;
  /** camino de reserva: 'coordinar' = sin pago, queda a confirmar por Ceci;
   *  'credito' = usó su seña a favor (src/lib/creditos.ts); desde dic-2026 se confirma sola (reservar.ts). */
  via?: 'pagar' | 'coordinar' | 'credito';
  /** seña que reserva el turno (lo único que se cobra por la web) */
  sena?: number | null;
  /** true = pagó la sesión COMPLETA por la web (no una seña): no queda saldo */
  pagoTotal?: boolean;
  /** Tratamiento completo (paquete) reservado con su primera sesión. */
  paquete?: {
    nombre: string;
    sesiones: number | null;
    monto?: number | null;
    /** false = Ceci confirmó los turnos sin haber visto el pago todavía */
    abonado?: boolean;
    /** sesiones agendadas, en orden, cada una con su link para cambiarla */
    fechas?: { fechaLabel: string; hora: string; link: string | null }[];
  } | null;
  /** link /mi-turno para que la paciente cambie el horario sola */
  linkCambio?: string | null;
};

/** Escapa caracteres HTML: los datos del cliente van dentro del HTML del email. */
export const esc = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string
  );

function bloqueDetalle(d: Datos) {
  const filas = [
    `<strong>Servicio:</strong> ${esc(d.modalidad)}`,
    // Con dirección: el mail tiene que decirle a la paciente adónde ir, igual
    // que el mensaje que Ceci manda a mano.
    d.sede ? `<strong>Dónde:</strong> ${esc(sedeConDireccion(d.sede))}` : '',
    d.fechaLabel ? `<strong>Cuándo:</strong> ${esc(d.fechaLabel)}${d.hora ? ' · ' + esc(d.hora) + ' h' : ''}` : '',
    `<strong>A nombre de:</strong> ${esc(d.nombre)}`,
    `<strong>WhatsApp:</strong> ${esc(d.telefono)}`,
  ].filter(Boolean);
  return `<div style="font-family:system-ui,sans-serif;line-height:1.7;color:#2a302b">${filas.map((f) => `<p style="margin:4px 0">${f}</p>`).join('')}</div>`;
}

/**
 * Línea de cobro para la clienta: qué señó y que el resto se abona en la
 * consulta. Sin cifra del saldo a propósito — el valor final puede cambiar
 * (ej. la consulta se bonifica al contratar un protocolo el mismo día).
 * Se omite si no hay seña registrada (ej. el Club, que se coordina aparte).
 */
function bloqueCobro(d: Datos) {
  if (d.paquete) {
    const n = d.paquete.sesiones;
    const monto = d.sena ?? d.paquete.monto;
    // PERFIL_PACIENTES_ACTIVO apagado: las sesiones siguientes las coordina Ceci.
    // No prometer autogestión.
    const fechas = d.paquete.fechas ?? [];
    const faltan = n != null ? Math.max(0, n - Math.max(1, fechas.length)) : 0;
    const lista = fechas.length
      ? `<p style="font-family:system-ui,sans-serif;color:#2a302b;margin:12px 0 4px"><strong>Tus sesiones:</strong></p>
    <ol style="font-family:system-ui,sans-serif;line-height:1.7;color:#2a302b;margin:0;padding-left:20px">${fechas
        .map((f) => `<li>${esc(f.fechaLabel)} · ${esc(f.hora)} h${f.link ? ` · <a href="${esc(f.link)}" style="color:#5d7a63">cambiar</a>` : ''}</li>`)
        .join('')}</ol>`
      : '';
    return `<p style="font-family:system-ui,sans-serif;line-height:1.7;color:#2a302b;margin:14px 0 0">
    <strong>Tratamiento completo${d.paquete.abonado === false ? '' : ' abonado'}${monto != null && d.paquete.abonado !== false ? `: $${esc(monto)}` : ''}</strong>${n ? ` · ${esc(n)} sesiones` : ''}.
  </p>${lista}
  <p style="font-family:system-ui,sans-serif;line-height:1.7;color:#55605a;margin:10px 0 0">${
    fechas.length > 1 ? 'Cada sesión la podés cambiar vos desde su link. ' : ''
  }${faltan > 0 ? `Te ${faltan === 1 ? 'queda 1 sesión' : `quedan ${faltan} sesiones`} por agendar: las coordinamos con vos por WhatsApp.` : ''}</p>`;
  }
  if (d.sena == null) return '';
  if (d.pagoTotal)
    return `<p style="font-family:system-ui,sans-serif;line-height:1.7;color:#2a302b;margin:14px 0 0">
    <strong>Sesión abonada completa:</strong> $${esc(d.sena)} · No tenés saldo a pagar ese día.
  </p>`;
  return `<p style="font-family:system-ui,sans-serif;line-height:1.7;color:#2a302b;margin:14px 0 0">
    <strong>Seña abonada:</strong> $${esc(d.sena)} · El saldo lo abonás en la consulta.
  </p>`;
}

/**
 * Link para que la paciente cambie el horario sola. Va con la condición de las
 * anticipación de su sede a la vista (24 h; 48 h en San José): es la misma
 * política de cancelación, no una regla nueva.
 */
function bloqueCambio(d: Datos) {
  if (!d.linkCambio) return '';
  return `<p style="font-family:system-ui,sans-serif;line-height:1.7;color:#2a302b;margin:16px 0 0">
    ¿Necesitás cambiar el horario? Podés elegir otro vos hasta ${anticipacionH(d.sede)} h antes del turno:
    <a href="${esc(d.linkCambio)}" style="color:#5d7a63;font-weight:600">cambiar mi horario</a>.
  </p>`;
}

/**
 * Avisa que el turno quedó CONFIRMADO. Nunca lanza error.
 * opts.online (default true): pago acreditado por MercadoPago. Si es false, la
 * confirmó Ceci a mano desde el panel (sin pago online), y el copy lo refleja.
 */
export async function notificarReservaConfirmada(d: Datos, opts: { online?: boolean; conCredito?: boolean } = {}) {
  try {
    const online = opts.online !== false;
    const ceci = process.env.CECI_NOTIF_EMAIL;
    const detalle = bloqueDetalle(d);
    const tareas: Promise<unknown>[] = [];
    if (ceci) {
      tareas.push(
        enviar(
          ceci,
          online
            ? `✅ Pago confirmado: ${d.nombre} (${d.modalidad})`
            : opts.conCredito
            ? `✅ Turno confirmado con seña a favor: ${d.nombre} (${d.modalidad})`
            : `✅ Turno confirmado: ${d.nombre} (${d.modalidad})`,
          `<h2 style="font-family:Georgia,serif;color:#2a302b">${online ? 'Turno confirmado (pago acreditado)' : 'Turno confirmado'}</h2>${detalle}<p style="color:#55605a">${
            opts.conCredito
              ? `El cupo quedó reservado. La seña${d.sena != null ? ` ($${esc(d.sena)})` : ''} está cubierta con su seña a favor de un turno que canceló a tiempo: no hay que cobrarla de nuevo. Ya está en tu calendario.`
              : 'El cupo quedó reservado.'
          }</p>`
        )
      );
    }
    if (d.email) {
      // El día y la hora van en el asunto: es lo que la paciente necesita ver
      // sin abrir el mail, y lo que después busca para no olvidarse del turno.
      const cuando = d.fechaLabel ? `${d.fechaLabel}${d.hora ? ' · ' + d.hora + ' h' : ''}` : null;
      tareas.push(
        enviar(
          d.email,
          cuando
            ? `✅ Turno confirmado: ${cuando} — Cecilia Gutiérrez · Cosmetología Médica`
            : '✅ Tu turno quedó confirmado — Cecilia Gutiérrez · Cosmetología Médica',
          `<h2 style="font-family:Georgia,serif;color:#2a302b">¡Turno confirmado!</h2>
           <p style="font-family:system-ui;color:#2a302b">${esc(d.nombre)}, ${
             online
               ? d.paquete
                 ? 'recibimos el pago de tu tratamiento por Mercado Pago y tu primera sesión quedó confirmada'
                 : d.pagoTotal
                 ? 'recibimos el pago de tu sesión por Mercado Pago y tu turno quedó confirmado'
                 : 'recibimos tu seña por MercadoPago y tu turno quedó confirmado'
               : opts.conCredito
                 ? 'usamos tu seña a favor y tu turno quedó confirmado'
               : d.sena != null
                 ? 'confirmamos tu pago y tu turno quedó agendado'
                 : 'confirmamos tu turno'
           }:</p>
           ${detalle}
           ${bloqueCobro(d)}
           ${bloqueCambio(d)}
           <p style="font-family:system-ui;color:#55605a">¡Te esperamos! Por cualquier duda, escribinos por WhatsApp.</p>
           ${bloquePolitica()}`
        )
      );
    }
    await Promise.allSettled(tareas);
  } catch {
    /* no bloquear por un error de email */
  }
}

/**
 * Datos bancarios para señar por transferencia. Vacío si todavía no se cargaron
 * en `src/data/pago.ts` (ahí el copy le dice que Ceci se los pasa por WhatsApp).
 */
function bloqueTransferencia(d: Datos) {
  if (!hayDatosTransferencia()) return '';
  // El concepto lleva el nombre para que Ceci pueda identificar la transferencia.
  const filas = [
    ...filasTransferencia(),
    { label: 'Concepto', valor: `${CONCEPTO_PREFIJO} ${d.nombre}` },
  ]
    .map((f) => `<p style="margin:4px 0"><strong>${esc(f.label)}:</strong> ${esc(f.valor)}</p>`)
    .join('');
  return `<div style="background:#f6f4ef;border-radius:10px;padding:14px 18px;margin:16px 0">
    <p style="font-family:system-ui,sans-serif;font-weight:600;color:#2a302b;margin:0 0 8px">
      Datos para transferir${d.sena != null ? ` la seña de $${esc(d.sena)}` : ''}
    </p>
    <div style="font-family:system-ui,sans-serif;line-height:1.7;color:#2a302b">${filas}</div>
  </div>`;
}

/** Política de cancelación, con el mismo texto que usa la web. */
function bloquePolitica() {
  return `<p style="font-family:system-ui,sans-serif;font-size:13px;line-height:1.6;color:#55605a;margin:18px 0 0;padding-top:14px;border-top:1px solid #e4e0d8">
    ${esc(POLITICA_CANCELACION)}
  </p>`;
}

/** Notifica a Ceci y (si dejó email) a la clienta. Nunca lanza error. */
export async function notificarReserva(d: Datos) {
  try {
    const ceci = process.env.CECI_NOTIF_EMAIL;
    const detalle = bloqueDetalle(d);
    const tareas: Promise<unknown>[] = [];
    const coordinar = d.via === 'coordinar';
    const conCredito = d.via === 'credito';
    const notaCeci = conCredito
      ? `El paciente usó su <strong>seña a favor</strong>${d.sena != null ? ` ($${esc(d.sena)})` : ''} de un turno que canceló a tiempo: no tiene que transferir nada. Confirmalo desde el panel (/admin → Hoy → “Para confirmar”): ya figura como pagado.`
      : coordinar
      ? `El paciente reservó para ${d.paquete ? `pagar el tratamiento completo (${esc(d.paquete.nombre)}) por transferencia${d.paquete.monto != null ? ` ($${esc(d.paquete.monto)})` : ''}` : `señar por transferencia${d.sena != null ? ` ($${esc(d.sena)})` : ''}`} y el cupo quedó retenido 2 horas. Cuando veas el pago, confirmala (o rechazala) desde el panel: /admin → “Reservas a confirmar”.`
      : d.pagoOnline
        ? 'El paciente está pagando por MercadoPago. Si el pago se acredita te llega otro aviso; no hace falta coordinar nada.'
        : 'Coordiná el pago con el paciente para confirmar.';
    const montoSena = d.sena != null ? `$${esc(d.sena)}` : 'la seña';
    const queTransferir = d.paquete
      ? `${d.paquete.monto != null ? `$${esc(d.paquete.monto)}` : 'el valor'} del tratamiento completo`
      : `${montoSena} de seña`;
    const notaClienta = conCredito
      ? 'Usaste tu seña a favor: no tenés que transferir nada. Ceci confirma tu turno y te llega la confirmación con el día y la hora. El saldo lo abonás en la consulta.'
      : coordinar
      ? `Tu turno queda reservado. Para confirmarlo, transferí ${queTransferir} y avisale a Ceci por WhatsApp: cuando vea el pago te llega la confirmación con el día y la hora.${d.paquete ? ' Este turno es tu primera sesión; las siguientes las coordinamos con vos por WhatsApp.' : ''}`
      : d.pagoOnline
        ? 'Cuando se acredite el pago te llega la confirmación por este medio. Si no llegaste a pagar, escribinos por WhatsApp.'
        : 'Para confirmar el turno, coordiná el pago por WhatsApp. ¡Te esperamos!';
    if (ceci) {
      tareas.push(
        enviar(
          ceci,
          conCredito
            ? `⏳ Reserva con seña a favor: ${d.nombre} (${d.modalidad})`
            : coordinar
            ? `⏳ Reserva a confirmar: ${d.nombre} (${d.modalidad})`
            : `Nueva reserva: ${d.nombre} (${d.modalidad})`,
          `<h2 style="font-family:Georgia,serif;color:#2a302b">${coordinar || conCredito ? 'Reserva a confirmar' : 'Nueva reserva'}</h2>${detalle}<p style="color:#55605a">${notaCeci}</p>`
        )
      );
    }
    if (d.email) {
      tareas.push(
        enviar(
          d.email,
          coordinar || conCredito
            ? 'Tu reserva quedó pre-reservada — Cecilia Gutiérrez · Cosmetología Médica'
            : 'Tu reserva con Cecilia Gutiérrez · Cosmetología Médica',
          `<h2 style="font-family:Georgia,serif;color:#2a302b">${coordinar || conCredito ? '¡Reserva recibida! (a confirmar)' : '¡Reserva recibida!'}</h2>
           <p style="font-family:system-ui;color:#2a302b">${esc(d.nombre)}, registramos tu reserva:</p>
           ${detalle}
           ${coordinar ? bloqueTransferencia(d) : ''}
           <p style="font-family:system-ui;color:#55605a">${notaClienta}</p>
           ${bloquePolitica()}`
        )
      );
    }
    await Promise.allSettled(tareas);
  } catch {
    /* no bloquear la reserva por un error de email */
  }
}

/**
 * Recordatorio del turno de mañana, a la paciente. Lo dispara el cron diario.
 * Solo datos operativos (cuándo, dónde, saldo): nada de promesas ni consejos
 * clínicos por mail. Nunca lanza error.
 */
export async function notificarRecordatorio(
  d: Datos & { saldo?: number | null; senaPagada?: number | null }
) {
  try {
    if (!d.email) return;
    const cuando = d.fechaLabel ? `${d.fechaLabel}${d.hora ? ' · ' + d.hora + ' h' : ''}` : null;
    // Si ya señó, se lo decimos: así el saldo no se lee como un cobro de más.
    const yaSeno = d.senaPagada != null && d.senaPagada > 0 ? ` (ya recibimos tu seña de $${esc(d.senaPagada)})` : '';
    const saldo =
      d.saldo != null && d.saldo > 0
        ? `<p style="font-family:system-ui;color:#2a302b">Te queda un saldo de <strong>$${esc(d.saldo)}</strong> para abonar en la consulta${yaSeno}.</p>`
        : '';
    await enviar(
      d.email,
      cuando ? `⏰ Recordatorio: tu turno es ${cuando}` : '⏰ Recordatorio de tu turno',
      `<h2 style="font-family:Georgia,serif;color:#2a302b">Te esperamos</h2>
       <p style="font-family:system-ui;color:#2a302b">${esc(d.nombre)}, te recordamos tu turno:</p>
       ${bloqueDetalle(d)}
       ${saldo}
       <p style="font-family:system-ui;color:#55605a">Si necesitás reprogramar, avisanos lo antes posible así liberamos el horario.</p>
       ${bloquePolitica()}`
    );
  } catch {
    /* el cron no debe caerse por un error de email */
  }
}

/**
 * Turno movido a otro día/hora. A la paciente (si tiene email) siempre que se
 * pida avisar; a Ceci solo si el cambio lo hizo la paciente desde su link (si
 * lo hizo Ceci, ya lo sabe). Nunca lanza error.
 */
export async function notificarReprogramacion(
  d: Datos & { antesLabel?: string | null },
  opts: { porPaciente: boolean; avisarPaciente?: boolean }
) {
  try {
    const cuando = d.fechaLabel ? `${d.fechaLabel}${d.hora ? ' · ' + d.hora + ' h' : ''}` : null;
    const tareas: Promise<unknown>[] = [];
    const ceci = process.env.CECI_NOTIF_EMAIL;
    // Cada cambio que hace la paciente le avisa SIEMPRE a Ceci, aunque falle el
    // mail a la paciente (van por separado, con allSettled).
    if (opts.porPaciente && !ceci) console.error('Reprogramación sin aviso a Ceci: falta CECI_NOTIF_EMAIL');
    if (opts.porPaciente && ceci) {
      tareas.push(
        enviar(
          ceci,
          `🔁 ${d.nombre} cambió su turno${cuando ? ': ' + cuando : ''}`,
          `<h2 style="font-family:Georgia,serif;color:#2a302b">Turno reprogramado por el paciente</h2>
           ${d.antesLabel ? `<p style="font-family:system-ui;color:#55605a">Antes: ${esc(d.antesLabel)}</p>` : ''}
           ${bloqueDetalle(d)}
           <p style="color:#55605a">El horario anterior quedó libre. La seña y el cobro siguen igual.</p>`
        ).then((ok) => {
          if (!ok) console.error('No salió el aviso a Ceci de la reprogramación de', d.nombre);
        })
      );
    }
    if (d.email && opts.avisarPaciente !== false) {
      tareas.push(
        enviar(
          d.email,
          cuando ? `🔁 Tu turno cambió: ${cuando}` : '🔁 Tu turno cambió de horario',
          `<h2 style="font-family:Georgia,serif;color:#2a302b">Tu turno tiene nuevo horario</h2>
           <p style="font-family:system-ui;color:#2a302b">${esc(d.nombre)}, ${
             opts.porPaciente ? 'registramos el cambio de tu turno' : 'tuvimos que mover tu turno. Disculpá el cambio'
           }. Así queda:</p>
           ${bloqueDetalle(d)}
           ${d.sena != null && d.sena > 0 ? '<p style="font-family:system-ui;line-height:1.7;color:#2a302b">Tu seña sigue vigente para el nuevo horario.</p>' : ''}
           ${bloqueCambio(d)}
           <p style="font-family:system-ui;color:#55605a">Por cualquier duda, escribinos por WhatsApp.</p>
           ${bloquePolitica()}`
        )
      );
    }
    await Promise.allSettled(tareas);
  } catch {
    /* no bloquear por un error de email */
  }
}

/**
 * El paciente canceló su turno desde Mi cuenta (src/lib/cancelar.ts). A Ceci le
 * llega SIEMPRE el aviso (con la seña, si había, para que coordine qué hacer);
 * al paciente, la constancia. Nunca lanza error.
 */
export async function notificarCancelacion(d: Datos, opts: { confirmado: boolean; aFavor?: boolean }) {
  try {
    const cuando = d.fechaLabel ? `${d.fechaLabel}${d.hora ? ' · ' + d.hora + ' h' : ''}` : null;
    const tareas: Promise<unknown>[] = [];
    const ceci = process.env.CECI_NOTIF_EMAIL;
    const conSena = d.sena != null && d.sena > 0;
    if (!ceci) console.error('Cancelación sin aviso a Ceci: falta CECI_NOTIF_EMAIL');
    else {
      tareas.push(
        enviar(
          ceci,
          `❌ ${d.nombre} canceló su turno${cuando ? ': ' + cuando : ''}`,
          `<h2 style="font-family:Georgia,serif;color:#2a302b">Turno cancelado por el paciente</h2>
           ${bloqueDetalle(d)}
           <p style="font-family:system-ui;line-height:1.7;color:#2a302b">El horario quedó libre en la agenda.${
             conSena
               ? opts.aFavor
                 ? ` <strong>Tenía una seña de $${esc(d.sena)}</strong>: como canceló con la anticipación pedida, quedó a favor para su próximo turno (figura en su ficha y se usa sola cuando reserve desde su cuenta).`
                 : ` <strong>Tenía una seña de $${esc(d.sena)}</strong> y no tiene ficha: guardásela para su próximo turno.`
               : ''
           }</p>`
        ).then((ok) => { if (!ok) console.error('No salió el aviso a Ceci de la cancelación de', d.nombre); })
      );
    }
    if (d.email) {
      tareas.push(
        enviar(
          d.email,
          cuando ? `Cancelaste tu turno del ${cuando}` : 'Cancelaste tu turno',
          `<h2 style="font-family:Georgia,serif;color:#2a302b">Tu turno quedó cancelado</h2>
           <p style="font-family:system-ui;color:#2a302b;line-height:1.6">${esc(d.nombre)}, registramos la cancelación de ${opts.confirmado ? 'tu turno' : 'tu reserva'}:</p>
           ${bloqueDetalle(d)}
           ${conSena ? `<p style="font-family:system-ui;line-height:1.7;color:#2a302b"><strong>Tu seña de $${esc(d.sena)} queda a favor para tu próximo turno.</strong> Cuando reserves desde la web con tu cuenta abierta, la usás en el último paso y no pagás otra.</p>` : ''}
           <p style="font-family:system-ui;color:#55605a;line-height:1.6">Cuando quieras volver, reservá desde la web o escribinos por WhatsApp.</p>`
        )
      );
    }
    await Promise.allSettled(tareas);
  } catch {
    /* no bloquear por un error de email */
  }
}

/**
 * Alerta urgente a Ceci: hay un pago acreditado que NO pudo confirmar el turno
 * (cupo ocupado por otra reserva, o monto distinto). Hay que reembolsar o
 * reacomodar a la clienta a mano. Nunca lanza error.
 */
export async function alertarPagoSinTurno(opts: {
  motivo: string;
  paymentId: string;
  reservaId: string;
  nombre?: string | null;
  telefono?: string | null;
  email?: string | null;
  monto?: number | null;
}) {
  try {
    const ceci = process.env.CECI_NOTIF_EMAIL;
    if (!ceci) return;
    const filas = [
      `<strong>Motivo:</strong> ${esc(opts.motivo)}`,
      `<strong>Pago MercadoPago:</strong> ${esc(opts.paymentId)}`,
      `<strong>Reserva:</strong> ${esc(opts.reservaId)}`,
      opts.nombre ? `<strong>Paciente:</strong> ${esc(opts.nombre)}` : '',
      opts.telefono ? `<strong>WhatsApp:</strong> ${esc(opts.telefono)}` : '',
      opts.email ? `<strong>Email:</strong> ${esc(opts.email)}` : '',
      opts.monto != null ? `<strong>Monto:</strong> $${esc(opts.monto)} UYU` : '',
    ].filter(Boolean);
    await enviar(
      ceci,
      `⚠️ Pago recibido SIN turno confirmado — revisar`,
      `<h2 style="font-family:Georgia,serif;color:#a76a4b">Atención: pago acreditado sin turno</h2>
       <div style="font-family:system-ui,sans-serif;line-height:1.7;color:#2a302b">${filas.map((f) => `<p style="margin:4px 0">${f}</p>`).join('')}</div>
       <p style="font-family:system-ui;color:#55605a">Contactá al paciente para reprogramar o devolver el dinero desde MercadoPago (Actividad → el pago → Devolver dinero).</p>`
    );
  } catch {
    /* nunca bloquear el webhook por un error de email */
  }
}

/**
 * "Volvé a consultar": invitación a la consulta de seguimiento, un mes después
 * de la última, si la paciente no tiene otro turno. Lo dispara el cron diario
 * (ver src/lib/pacientes.ts). Sin promesas de resultados: la consulta de
 * control es para revisar y ajustar, no para "lograr" nada. Lleva el link de
 * baja de estos recordatorios (no afecta los avisos de turnos).
 * Devuelve true si Resend lo aceptó. Nunca lanza error.
 */
export async function notificarVolverConsulta(d: {
  nombre: string;
  email: string;
  linkReservar: string;
  linkBaja: string;
}): Promise<boolean> {
  try {
    const nombre = d.nombre.trim().split(/\s+/)[0] || d.nombre;
    const P = 'font-family:system-ui,sans-serif;line-height:1.7;color:#2a302b';
    return await enviar(
      d.email,
      `${nombre}, ¿cómo viene tu piel?`,
      `<div style="max-width:560px">
       <h2 style="font-family:Georgia,serif;color:#2a302b;margin:0 0 12px">¿Cómo viene tu piel?</h2>
       <p style="${P}">Hola, ${esc(nombre)}:</p>
       <p style="${P}">Ya pasó un mes desde tu última consulta y queríamos saber cómo estás.</p>
       <p style="${P}">La piel cambia con las estaciones, el ritmo de cada día y los hábitos. Por eso el seguimiento es parte del cuidado: en una consulta de control revisamos cómo respondió tu piel a la rutina y ajustamos lo que haga falta.</p>
       <p style="${P}">Si querés coordinar tu próxima consulta, elegí el día y el horario que mejor te quede:</p>
       <p style="margin:22px 0"><a href="${esc(d.linkReservar)}" style="display:inline-block;background:#5d7a63;color:#ffffff;text-decoration:none;font-family:system-ui,sans-serif;font-weight:600;padding:12px 22px;border-radius:999px">Agendar mi consulta</a></p>
       <p style="${P}">¿Preferís coordinarlo por WhatsApp? Escribinos al ${esc(site.contacto.whatsappDisplay)} y lo vemos.</p>
       <p style="${P}">Un abrazo,<br />Ceci</p>
       <p style="font-family:system-ui,sans-serif;font-size:12px;line-height:1.6;color:#55605a;margin:22px 0 0;padding-top:14px;border-top:1px solid #e4e0d8">
         Te escribimos porque te atendiste con Ceci. Si no querés recibir más estos recordatorios de seguimiento,
         <a href="${esc(d.linkBaja)}" style="color:#55605a">tocá acá</a>. Los avisos de tus turnos te siguen llegando igual.
       </p>
       </div>`
    );
  } catch {
    return false;
  }
}

/**
 * Link mágico para entrar a "Mi cuenta" (perfil de paciente). Lo pide ella
 * misma desde /mi-cuenta, o se lo manda Ceci desde la ficha para que complete
 * su registro (`invitacion`). Solo sale con PERFIL_PACIENTES_ACTIVO=true (lo
 * controlan las APIs). Devuelve true si Resend lo aceptó. Nunca lanza error.
 */
export async function enviarAccesoCuenta(d: {
  nombre: string;
  email: string;
  link: string;
  /** ej. "20 minutos", "3 días" */
  vence: string;
  invitacion?: boolean;
  /** Mi cuenta abierta solo para cursos (perfil completo apagado). */
  soloCursos?: boolean;
}): Promise<boolean> {
  try {
    const nombre = d.nombre.trim().split(/\s+/)[0] || d.nombre;
    const P = 'font-family:system-ui,sans-serif;line-height:1.7;color:#2a302b';
    const asunto = d.invitacion ? `${nombre}, ¿cómo sentís tu piel hoy?` : 'Tu link para entrar a tu cuenta';
    const intro = d.invitacion
      ? `<p style="${P}">Para seguir tu evolución, te pido que completes tu registro: cómo sentís la piel y qué productos estás usando. Son unos minutos y lo revisamos en conjunto en la próxima consulta.</p>`
      : d.soloCursos
        ? `<p style="${P}">Pediste entrar a tu cuenta. Desde ahí ves tus cursos, cada módulo y tu avance.</p>`
        : `<p style="${P}">Pediste entrar a tu cuenta. Desde ahí ves tus turnos, las indicaciones de cada consulta, tu registro de piel y tus cursos.</p>`;
    return await enviar(
      d.email,
      asunto,
      `<div style="max-width:560px">
       <h2 style="font-family:Georgia,serif;color:#2a302b;margin:0 0 12px">${d.invitacion ? 'Tu registro de piel' : 'Entrá a tu cuenta'}</h2>
       <p style="${P}">Hola, ${esc(nombre)}:</p>
       ${intro}
       <p style="margin:22px 0"><a href="${esc(d.link)}" style="display:inline-block;background:#5d7a63;color:#ffffff;text-decoration:none;font-family:system-ui,sans-serif;font-weight:600;padding:12px 22px;border-radius:999px">${d.invitacion ? 'Completar mi registro' : 'Entrar a mi cuenta'}</a></p>
       <p style="${P}">El botón sirve una sola vez y vence en ${esc(d.vence)}. Si venció, pedí otro en la web. No hace falta contraseña.</p>
       ${d.invitacion ? `<p style="${P}">Un abrazo,<br />Ceci</p>` : ''}
       <p style="font-family:system-ui,sans-serif;font-size:12px;line-height:1.6;color:#55605a;margin:22px 0 0;padding-top:14px;border-top:1px solid #e4e0d8">
         Si no pediste este mail, ignoralo: nadie puede entrar sin este botón.
       </p>
       </div>`
    );
  } catch {
    return false;
  }
}

/** Datos de una compra online (Club o paquete). */
type DatosCompra = {
  producto: string;
  nombre: string;
  telefono: string;
  email?: string | null;
  /** Monto ya formateado con su moneda ("$4.320", "U$S 200"). */
  monto: string;
  /** Moneda del precio ('USD' = Club Premium): elige la cuenta para transferir. */
  moneda?: string | null;
  via: 'mercadopago' | 'transferencia';
  /** Concepto de la transferencia ("Club Ana Pérez"). */
  concepto?: string;
  /** Cuotas del pago aprobado por Mercado Pago (si se sabe). */
  cuotas?: number | null;
  /** Aclaración del monto (ej. "U$S 220 convertido por Mercado Pago"). */
  nota?: string | null;
  /** true = es un paquete de sesiones (las coordina Ceci por WhatsApp). */
  esPaquete?: boolean;
};

function bloqueCompra(d: DatosCompra) {
  const filas = [
    `<strong>Compra:</strong> ${esc(d.producto)}`,
    `<strong>Monto:</strong> ${esc(d.monto)}${d.nota ? ` (${esc(d.nota)})` : d.via === 'mercadopago' ? ' (precio publicado + 10% por Mercado Pago)' : ''}${d.cuotas && d.cuotas > 1 ? ` · en ${esc(d.cuotas)} cuotas` : ''}`,
    `<strong>A nombre de:</strong> ${esc(d.nombre)}`,
    `<strong>WhatsApp:</strong> ${esc(d.telefono)}`,
  ];
  return `<div style="font-family:system-ui,sans-serif;line-height:1.7;color:#2a302b">${filas.map((f) => `<p style="margin:4px 0">${f}</p>`).join('')}</div>`;
}

function bloqueTransferenciaCompra(d: DatosCompra) {
  if (!hayDatosTransferencia()) return '';
  const filas = [...filasTransferencia(d.moneda ?? 'UYU'), { label: 'Concepto', valor: d.concepto ?? d.nombre }]
    .map((f) => `<p style="margin:4px 0"><strong>${esc(f.label)}:</strong> ${esc(f.valor)}</p>`)
    .join('');
  return `<div style="background:#f6f4ef;border-radius:10px;padding:14px 18px;margin:16px 0">
    <p style="font-family:system-ui,sans-serif;font-weight:600;color:#2a302b;margin:0 0 8px">Datos para transferir ${esc(d.monto)}</p>
    <div style="font-family:system-ui,sans-serif;line-height:1.7;color:#2a302b">${filas}</div>
  </div>`;
}

const queSigue = (d: DatosCompra) =>
  d.esPaquete
    ? 'Ceci te escribe por WhatsApp para coordinar tus sesiones.'
    : 'Ceci te escribe por WhatsApp para coordinar tu primera consulta del Club.';

/**
 * Compra registrada (todavía sin pagar): aviso a Ceci y a la clienta. Si eligió
 * transferencia, el mail lleva los datos bancarios y el precio publicado.
 * Nunca lanza error.
 */
export async function notificarCompra(d: DatosCompra, opts: { checkout?: boolean } = {}) {
  try {
    const ceci = process.env.CECI_NOTIF_EMAIL;
    const transf = d.via === 'transferencia';
    const tareas: Promise<unknown>[] = [];
    if (ceci) {
      tareas.push(
        enviar(
          ceci,
          transf ? `⏳ Compra a confirmar: ${d.nombre} (${d.producto})` : `Nueva compra: ${d.nombre} (${d.producto})`,
          `<h2 style="font-family:Georgia,serif;color:#2a302b">${transf ? 'Compra a confirmar' : 'Nueva compra'}</h2>${bloqueCompra(d)}
           <p style="color:#55605a">${
             transf
               ? 'Va a pagar por transferencia. Cuando veas el pago, confirmala desde el panel: /admin → Reservas → “Reservas a confirmar”.'
               : opts.checkout
                 ? 'Está pagando por Mercado Pago. Si el pago se acredita te llega otro aviso.'
                 : 'Mercado Pago no respondió: coordiná el pago con el paciente.'
           }</p>`
        )
      );
    }
    if (d.email) {
      tareas.push(
        enviar(
          d.email,
          `Registramos tu compra: ${d.producto} — Cecilia Gutiérrez · Cosmetología Médica`,
          `<h2 style="font-family:Georgia,serif;color:#2a302b">¡Compra registrada!</h2>
           <p style="font-family:system-ui;color:#2a302b">${esc(d.nombre)}, registramos tu compra:</p>
           ${bloqueCompra(d)}
           ${transf ? bloqueTransferenciaCompra(d) : ''}
           <p style="font-family:system-ui;color:#55605a">${
             transf
               ? 'Cuando transfieras, mandale el comprobante a Ceci por WhatsApp. Al verlo, te llega la confirmación por este medio.'
               : 'Cuando se acredite el pago te llega la confirmación por este medio.'
           }</p>`
        )
      );
    }
    await Promise.allSettled(tareas);
  } catch {
    /* no bloquear la compra por un error de email */
  }
}

/** Compra pagada (Mercado Pago aprobado o Ceci confirmó la transferencia). Nunca lanza error. */
export async function notificarCompraConfirmada(d: DatosCompra) {
  try {
    const ceci = process.env.CECI_NOTIF_EMAIL;
    const tareas: Promise<unknown>[] = [];
    if (ceci && d.via === 'mercadopago') {
      tareas.push(
        enviar(
          ceci,
          `✅ Compra pagada: ${d.nombre} (${d.producto})`,
          `<h2 style="font-family:Georgia,serif;color:#2a302b">Compra pagada por Mercado Pago</h2>${bloqueCompra(d)}
           <p style="color:#55605a">Escribile para coordinar ${d.esPaquete ? 'las sesiones' : 'la primera consulta'}.</p>`
        )
      );
    }
    if (d.email) {
      tareas.push(
        enviar(
          d.email,
          `✅ Compra confirmada: ${d.producto} — Cecilia Gutiérrez · Cosmetología Médica`,
          `<h2 style="font-family:Georgia,serif;color:#2a302b">¡Compra confirmada!</h2>
           <p style="font-family:system-ui;color:#2a302b">${esc(d.nombre)}, ${
             d.via === 'mercadopago' ? 'recibimos tu pago por Mercado Pago' : 'confirmamos tu transferencia'
           }:</p>
           ${bloqueCompra(d)}
           <p style="font-family:system-ui;color:#55605a">${queSigue(d)} Por cualquier duda, escribinos por WhatsApp.</p>`
        )
      );
    }
    await Promise.allSettled(tareas);
  } catch {
    /* no bloquear por un error de email */
  }
}

/**
 * Curso pagado (Formación): a la alumna, su link personal de acceso al material;
 * a Ceci, el aviso de la venta (con el mismo link, por si hay que reenviarlo).
 * Devuelve true si el mail de la alumna salió. Nunca lanza error.
 */
export async function notificarCursoPagado(d: {
  curso: string;
  nombre: string;
  email: string;
  telefono?: string | null;
  monto: string;
  cuotas?: number | null;
  link: string;
  /** Regalo: `nombre`/`email` son de quien lo recibe; acá, quien lo pagó. */
  regalo?: { de: string; deEmail: string; mensaje?: string | null } | null;
}): Promise<boolean> {
  if (d.regalo) return notificarCursoRegalado({ ...d, regalo: d.regalo });
  try {
    const ceci = process.env.CECI_NOTIF_EMAIL;
    const boton = `<p style="margin:24px 0"><a href="${esc(d.link)}" style="background:#c0805f;color:#fff;text-decoration:none;padding:13px 22px;border-radius:999px;font-family:system-ui,sans-serif;font-weight:600">Entrar a mi curso</a></p>`;
    const alumna = enviar(
      d.email,
      `Tu acceso al curso ${d.curso} — Cecilia Gutiérrez · Cosmetología Médica`,
      `<h2 style="font-family:Georgia,serif;color:#2a302b">¡Te damos la bienvenida a ${esc(d.curso)}!</h2>
       <p style="font-family:system-ui;color:#2a302b;line-height:1.6">${esc(d.nombre)}, recibimos tu pago por Mercado Pago (${esc(d.monto)}${d.cuotas && d.cuotas > 1 ? ` en ${d.cuotas} cuotas` : ''}).</p>
       <p style="font-family:system-ui;color:#2a302b;line-height:1.6">Desde este link entrás a las clases y a tu material descargable, cuando quieras:</p>
       ${boton}
       <p style="font-family:system-ui;color:#55605a;font-size:14px;line-height:1.6">El link es personal: guardá este mail para volver a entrar. También encontrás tus cursos y tu avance en <a href="${esc(new URL(d.link).origin)}/mi-cuenta" style="color:#4f5d4c">Mi cuenta</a>, entrando con este email. Si tenés cualquier duda, escribinos por WhatsApp.</p>
       <p style="font-family:system-ui;color:#55605a;font-size:13px;line-height:1.6">Este curso tiene fines educativos y no reemplaza una consulta personalizada ni médica cuando haga falta.</p>`
    );
    const aviso = ceci
      ? enviar(
          ceci,
          `🎓 Curso vendido: ${d.nombre} (${d.curso})`,
          `<h2 style="font-family:Georgia,serif;color:#2a302b">Nueva inscripción</h2>
           <div style="font-family:system-ui,sans-serif;line-height:1.7;color:#2a302b">
             <p style="margin:4px 0"><strong>Curso:</strong> ${esc(d.curso)}</p>
             <p style="margin:4px 0"><strong>Quién:</strong> ${esc(d.nombre)}</p>
             <p style="margin:4px 0"><strong>Email:</strong> ${esc(d.email)}</p>
             ${d.telefono ? `<p style="margin:4px 0"><strong>WhatsApp:</strong> ${esc(d.telefono)}</p>` : ''}
             <p style="margin:4px 0"><strong>Pagó:</strong> ${esc(d.monto)} por Mercado Pago</p>
           </div>
           <p style="font-family:system-ui;color:#55605a">Ya le mandamos su acceso. Si no le llega, reenviale este link: <a href="${esc(d.link)}">${esc(d.link)}</a></p>`
        )
      : Promise.resolve(false);
    const [r] = await Promise.allSettled([alumna, aviso]);
    return r.status === 'fulfilled' && r.value === true;
  } catch {
    return false;
  }
}

/**
 * Curso comprado PARA REGALAR: el acceso le llega a quien lo recibe (con el
 * nombre de quien se lo regala y su mensaje), y a quien pagó le llega la
 * constancia. A Ceci, el aviso de venta. Devuelve true si salió el mail de la
 * alumna. Nunca lanza error.
 */
async function notificarCursoRegalado(d: {
  curso: string;
  nombre: string;
  email: string;
  monto: string;
  cuotas?: number | null;
  link: string;
  regalo: { de: string; deEmail: string; mensaje?: string | null };
}): Promise<boolean> {
  try {
    const ceci = process.env.CECI_NOTIF_EMAIL;
    const p = 'font-family:system-ui;color:#2a302b;line-height:1.6';
    const mensaje = d.regalo.mensaje
      ? `<blockquote style="margin:18px 0;padding:12px 16px;border-left:3px solid #c0805f;background:#faf6f0;font-family:Georgia,serif;color:#2a302b;line-height:1.5;white-space:pre-line">${esc(d.regalo.mensaje)}</blockquote>`
      : '';
    const alumna = enviar(
      d.email,
      `${d.regalo.de} te regaló el curso ${d.curso} — Cecilia Gutiérrez · Cosmetología Médica`,
      `<h2 style="font-family:Georgia,serif;color:#2a302b">${esc(d.nombre)}, tenés un regalo</h2>
       <p style="${p}"><strong>${esc(d.regalo.de)}</strong> te regaló el curso <strong>${esc(d.curso)}</strong> de Cecilia Gutiérrez · Cosmetología Médica.</p>
       ${mensaje}
       <p style="${p}">Ya es tuyo: desde este link entrás a los módulos y al material descargable, cuando quieras y a tu ritmo.</p>
       <p style="margin:24px 0"><a href="${esc(d.link)}" style="background:#c0805f;color:#fff;text-decoration:none;padding:13px 22px;border-radius:999px;font-family:system-ui,sans-serif;font-weight:600">Abrir mi regalo</a></p>
       <p style="font-family:system-ui;color:#55605a;font-size:14px;line-height:1.6">El link es personal: guardá este mail para volver a entrar. También encontrás tu curso y tu avance en <a href="${esc(new URL(d.link).origin)}/mi-cuenta" style="color:#4f5d4c">Mi cuenta</a>, entrando con este email.</p>
       <p style="font-family:system-ui;color:#55605a;font-size:13px;line-height:1.6">Este curso tiene fines educativos y no reemplaza una consulta personalizada ni médica cuando haga falta.</p>`
    );
    const quienRegala = enviar(
      d.regalo.deEmail,
      `Tu regalo para ${d.nombre} ya está en su correo — Cecilia Gutiérrez · Cosmetología Médica`,
      `<h2 style="font-family:Georgia,serif;color:#2a302b">¡Gracias por tu regalo!</h2>
       <p style="${p}">${esc(d.regalo.de)}, recibimos tu pago por Mercado Pago (${esc(d.monto)}${d.cuotas && d.cuotas > 1 ? ` en ${d.cuotas} cuotas` : ''}) por el curso <strong>${esc(d.curso)}</strong>.</p>
       <p style="${p}">A <strong>${esc(d.nombre)}</strong> (${esc(d.email)}) ya le mandamos el mail con su acceso${d.regalo.mensaje ? ' y tu mensaje' : ''}. Si no lo encuentra, que revise el correo no deseado; y si escribiste mal su email, respondé este mail o escribinos por WhatsApp y lo corregimos.</p>`
    );
    const aviso = ceci
      ? enviar(
          ceci,
          `🎁 Curso regalado: ${d.nombre} (${d.curso})`,
          `<h2 style="font-family:Georgia,serif;color:#2a302b">Curso de regalo</h2>
           <div style="font-family:system-ui,sans-serif;line-height:1.7;color:#2a302b">
             <p style="margin:4px 0"><strong>Curso:</strong> ${esc(d.curso)}</p>
             <p style="margin:4px 0"><strong>Lo recibe:</strong> ${esc(d.nombre)} (${esc(d.email)})</p>
             <p style="margin:4px 0"><strong>Lo regala:</strong> ${esc(d.regalo.de)} (${esc(d.regalo.deEmail)})</p>
             <p style="margin:4px 0"><strong>Pagó:</strong> ${esc(d.monto)} por Mercado Pago</p>
           </div>
           <p style="font-family:system-ui;color:#55605a">Ya le mandamos su acceso. Si no le llega, reenviale este link: <a href="${esc(d.link)}">${esc(d.link)}</a></p>`
        )
      : Promise.resolve(false);
    const [r] = await Promise.allSettled([alumna, quienRegala, aviso]);
    return r.status === 'fulfilled' && r.value === true;
  } catch {
    return false;
  }
}

/**
 * Acceso a un curso mandado desde el panel: reenvío (no le llegó / lo perdió) o
 * acceso dado a mano por Ceci (pagó por transferencia, regalo). Solo a la alumna.
 * Devuelve true si Resend lo aceptó. Nunca lanza error.
 */
export async function enviarAccesoCurso(d: {
  curso: string;
  nombre: string;
  email: string;
  link: string;
  reenvio?: boolean;
}): Promise<boolean> {
  try {
    return await enviar(
      d.email,
      `${d.reenvio ? 'Tu link' : 'Tu acceso'} al curso ${d.curso} — Cecilia Gutiérrez · Cosmetología Médica`,
      `<h2 style="font-family:Georgia,serif;color:#2a302b">${d.reenvio ? 'Acá está tu acceso' : `¡Te damos la bienvenida a ${esc(d.curso)}!`}</h2>
       <p style="font-family:system-ui;color:#2a302b;line-height:1.6">${esc(d.nombre)}, ${
         d.reenvio
           ? `te reenviamos el link de <strong>${esc(d.curso)}</strong>.`
           : 'ya tenés acceso a tu curso.'
       } Desde acá entrás a las clases y a tu material descargable, cuando quieras:</p>
       <p style="margin:24px 0"><a href="${esc(d.link)}" style="background:#c0805f;color:#fff;text-decoration:none;padding:13px 22px;border-radius:999px;font-family:system-ui,sans-serif;font-weight:600">Entrar a mi curso</a></p>
       <p style="font-family:system-ui;color:#55605a;font-size:14px;line-height:1.6">El link es personal: guardá este mail para volver a entrar. También encontrás tus cursos y tu avance en <a href="${esc(new URL(d.link).origin)}/mi-cuenta" style="color:#4f5d4c">Mi cuenta</a>, entrando con este email. Si tenés cualquier duda, escribinos por WhatsApp.</p>
       <p style="font-family:system-ui;color:#55605a;font-size:13px;line-height:1.6">Este curso tiene fines educativos y no reemplaza una consulta personalizada ni médica cuando haga falta.</p>`
    );
  } catch {
    return false;
  }
}

// ---------- Portal de pacientes (dic-2026) ----------
// Ninguno de estos mails lleva lo que escribió la paciente ni lo que respondió
// Ceci: son datos de salud. Solo avisan y llevan al lugar donde se lee.
// Los llama src/lib/portal.ts, solo con PORTAL_AVISOS_ACTIVO y en producción.

/** A Ceci: una paciente le escribió o mandó un check-in desde su cuenta. */
export async function avisarCeciPortal(d: { nombre: string; tipo: 'mensaje' | 'checkin'; panel: string }): Promise<boolean> {
  const ceci = process.env.CECI_NOTIF_EMAIL;
  if (!ceci) return false;
  try {
    const P = 'font-family:system-ui,sans-serif;line-height:1.7;color:#2a302b';
    const que = d.tipo === 'mensaje' ? 'te mandó un mensaje' : 'te contó cómo viene después de su sesión';
    return await enviar(
      ceci,
      `${d.nombre} ${que}`,
      `<div style="max-width:560px">
       <p style="${P}"><strong>${esc(d.nombre)}</strong> ${que} desde su cuenta.</p>
       <p style="${P}">Por privacidad, el contenido no va en el mail: lo ves en el panel, en Hoy → "Te escribieron".</p>
       <p style="margin:22px 0"><a href="${esc(d.panel)}" style="display:inline-block;background:#4f5d4c;color:#ffffff;text-decoration:none;font-family:system-ui,sans-serif;font-weight:600;padding:12px 22px;border-radius:999px">Abrir el panel</a></p>
       </div>`
    );
  } catch {
    return false;
  }
}

/** A la paciente: Ceci le respondió. Lleva un link de entrada directo a sus mensajes. */
export async function avisarRespuestaPaciente(d: { nombre: string; email: string; link: string; vence: string }): Promise<boolean> {
  try {
    const nombre = d.nombre.trim().split(/\s+/)[0] || d.nombre;
    const P = 'font-family:system-ui,sans-serif;line-height:1.7;color:#2a302b';
    return await enviar(
      d.email,
      `${nombre}, Ceci te respondió`,
      `<div style="max-width:560px">
       <h2 style="font-family:Georgia,serif;color:#2a302b;margin:0 0 12px">Tenés una respuesta de Ceci</h2>
       <p style="${P}">Hola, ${esc(nombre)}:</p>
       <p style="${P}">Ceci te respondió en tu cuenta. Por privacidad, el mensaje no va en este mail: lo leés entrando con el botón.</p>
       <p style="margin:22px 0"><a href="${esc(d.link)}" style="display:inline-block;background:#4f5d4c;color:#ffffff;text-decoration:none;font-family:system-ui,sans-serif;font-weight:600;padding:12px 22px;border-radius:999px">Leer la respuesta</a></p>
       <p style="${P}">El botón sirve una sola vez y vence en ${esc(d.vence)}. Si venció, pedí otro en la web. No hace falta contraseña.</p>
       <p style="font-family:system-ui,sans-serif;font-size:12px;line-height:1.6;color:#55605a;margin:22px 0 0;padding-top:14px;border-top:1px solid #e4e0d8">
         Si no esperabas este mail, ignoralo: nadie puede entrar sin este botón.
       </p>
       </div>`
    );
  } catch {
    return false;
  }
}
