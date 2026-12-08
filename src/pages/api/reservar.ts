import type { APIRoute } from 'astro';
import { getSql, ensureDuracionMin, ensureFranjas, ensureConfirmacion, ensureNewsletter, ensurePacientes, ensureCompras, ensureGestion } from '../../lib/db';
import { baseUrl, normalizarEmail, pedirSuscripcion } from '../../lib/newsletter';
import { vincularPendientes } from '../../lib/pacientes';
import { duracionDeTurno } from '../../lib/agenda';
import { notificarReserva, notificarCompra, notificarReservaConfirmada } from '../../lib/email';
import { crearEventoReserva } from '../../lib/calendar';
import { enviarWhatsApp } from '../../lib/whatsapp';
import { linkAutogestion, fechaLarga } from '../../lib/reprogramar';
import { sedeConDireccion } from '../../data/sedes';
import { ensureGoogleEventId } from '../../lib/db';
import { crearPreferencia, mpConfigurado, origenPublico } from '../../lib/mercadopago';
import { requiereSede, SESION_ID } from '../../lib/precios';
import { categoriasTratamientos } from '../../data/tratamientos';
import { esMembresia as esMembresiaClub } from '../../data/club';
import {
  pagoMembresiasActivo,
  productoPorId,
  montoPorVia,
  formatMonto,
  MAX_CUOTAS,
  PAQUETE_ID,
  productoSesion,
  modoReserva,
  paquetesDeTratamiento,
  sesionesDePaquete,
  frecuenciaDias,
  diasEntre,
  type Producto,
} from '../../lib/compras';
import { leerPrecios, senaDeReserva } from '../../lib/precios-vigentes';
import { pacienteActual, perfilActivo } from '../../lib/cuenta';
import { creditosDisponibles, ensureCreditos, usarCredito } from '../../lib/creditos';
import { ensurePerfil } from '../../lib/db';

export const prerender = false;

const NOMBRE_MODALIDAD: Record<string, string> = {
  presencial: 'Consulta Presencial',
  virtual: 'Consulta Virtual',
  'skincare-inteligente': 'Asesoramiento Skincare Inteligente',
  sesion: 'Sesión de tratamiento',
  club: 'Club de las Estaciones',
  'club-premium': 'Club de las Estaciones Premium',
  // Solo con PAGO_MEMBRESIAS_ACTIVO (si no, se rechaza más abajo).
  paquete: 'Paquete de sesiones',
};

// Tope de reservas "a confirmar" (sin pago) SIMULTÁNEAS por sede: evita que las
// reservas sin pago tapen la agenda de una sede mientras esperan validación.
const CAP_A_CONFIRMAR: Record<string, number> = { montevideo: 3, 'san-jose': 4, online: 3 };

function labelFecha(iso?: string | null) {
  if (!iso) return null;
  try {
    return new Date(iso + 'T12:00:00Z').toLocaleDateString('es-UY', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
  } catch {
    return iso;
  }
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function nombreSede(slug: string | null) {
  if (slug === 'montevideo') return 'Montevideo';
  if (slug === 'san-jose') return 'San José';
  return null;
}

// Rate limit in-memory por IP (mismo criterio que admin/login.ts): cada reserva
// bloquea un cupo por 30 min y dispara emails, así que un loop sin freno puede
// vaciar la agenda y spamear Resend. Por instancia serverless, pero corta el abuso barato.
const intentosPorIp = new Map<string, { count: number; resetAt: number }>();
const RL_VENTANA_MS = 10 * 60 * 1000;
const RL_MAX = 8;
function rateLimitOk(ip: string): boolean {
  const ahora = Date.now();
  const cur = intentosPorIp.get(ip);
  if (!cur || cur.resetAt < ahora) {
    intentosPorIp.set(ip, { count: 1, resetAt: ahora + RL_VENTANA_MS });
    return true;
  }
  cur.count++;
  return cur.count <= RL_MAX;
}

// POST /api/reservar  → crea la reserva (pendiente_pago) y BLOQUEA el cupo.
export const POST: APIRoute = async ({ request, clientAddress, cookies }) => {
  let ip = 'desconocida';
  try {
    ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || clientAddress || 'desconocida';
  } catch {
    /* clientAddress puede lanzar en build/prerender */
  }
  if (!rateLimitOk(ip)) {
    return json({ ok: false, error: 'Demasiados intentos. Esperá unos minutos y probá de nuevo.' }, 429);
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'Cuerpo inválido' }, 400);
  }

  const { modalidad, sede, nombre, telefono, email } = body ?? {};
  // let: en el tratamiento completo la sesión 1 es la primera fecha elegida.
  let { fecha, hora } = body ?? {};
  // Tratamiento elegido desde la home (solo para la sesión en sede). Se valida
  // contra el catálogo: un id desconocido se ignora y queda como sesión genérica.
  const tratamientoElegido =
    modalidad === SESION_ID && typeof body?.tratamiento === 'string'
      ? categoriasTratamientos.flatMap((c) => c.tratamientos).find((t) => t.id === body.tratamiento) ?? null
      : null;
  const tratamientoNombre = tratamientoElegido?.nombre ?? null;
  const servicioNombre = tratamientoNombre
    ? `Sesión de tratamiento: ${tratamientoNombre}`
    : NOMBRE_MODALIDAD[modalidad] ?? modalidad;
  // El email es obligatorio: la confirmación del turno (con día y hora) se manda
  // por ese medio, tanto si paga por MercadoPago como si la confirma Ceci.
  if (!modalidad || !nombre || !telefono || !email) {
    return json({ ok: false, error: 'Faltan datos obligatorios' }, 400);
  }

  // Compra online (Club o paquete): solo con el cobro nuevo prendido. Apagado,
  // el Club sigue como siempre (coordinar con Ceci) y los paquetes no existen acá.
  const cobroCompras = pagoMembresiasActivo();
  if (modalidad === PAQUETE_ID && !cobroCompras) return json({ ok: false, error: 'Modalidad inválida' }, 400);
  const esMembresia = esMembresiaClub(modalidad) || modalidad === PAQUETE_ID; // sin fecha ni hora
  if (!esMembresia && (!fecha || !hora)) {
    return json({ ok: false, error: 'Falta fecha u hora' }, 400);
  }

  // Validación de formato y límites. Neon usa placeholders (no hay SQL injection),
  // pero validamos igual para no guardar datos corruptos ni fechas pasadas.
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const nombreT = str(nombre);
  const telT = str(telefono);
  const emailT = str(email);
  if (!(modalidad in NOMBRE_MODALIDAD)) return json({ ok: false, error: 'Modalidad inválida' }, 400);
  if (nombreT.length < 2 || nombreT.length > 120) return json({ ok: false, error: 'Nombre inválido' }, 400);
  if (telT.length < 5 || telT.length > 40) return json({ ok: false, error: 'Teléfono inválido' }, 400);
  if (!emailT || emailT.length > 160 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailT))
    return json({ ok: false, error: 'Email inválido' }, 400);
  if (!esMembresia) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return json({ ok: false, error: 'Fecha inválida' }, 400);
    if (!/^\d{2}:\d{2}$/.test(hora)) return json({ ok: false, error: 'Hora inválida' }, 400);
    // Fecha y hora de hoy en Uruguay (UTC-3): no permitimos reservar en el pasado,
    // ni horas de hoy que ya transcurrieron.
    const ahoraUYiso = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
    const hoyUY = ahoraUYiso.slice(0, 10);
    if (fecha < hoyUY) return json({ ok: false, error: 'La fecha ya pasó' }, 400);
    if (fecha === hoyUY && hora <= ahoraUYiso.slice(11, 16))
      return json({ ok: false, error: 'Esa hora ya pasó' }, 400);
  }
  // Una consulta presencial necesita sede real: sin esto, un POST directo caería
  // en el cupo 'online' y bloquearía los horarios de las consultas virtuales.
  if (requiereSede(modalidad) && !nombreSede(str(sede)))
    return json({ ok: false, error: 'Elegí la sede (Montevideo o San José)' }, 400);

  // El monto lo fija el servidor según la modalidad. NUNCA se toma del cliente
  // (el body podría venir manipulado con precio: 1). Ver src/lib/precios.ts.
  // Es la SEÑA que reserva el turno, no el total del servicio: el saldo se
  // abona en la consulta. El webhook de MP valida el pago contra este valor.
  // La seña puede ser propia del tratamiento (la carga Ceci en /admin → Precios):
  // sale de los precios vigentes de la base, igual que lo que muestra /reservar.
  const precios = await leerPrecios();
  let precioNum = senaDeReserva(precios, modalidad, tratamientoElegido?.id ?? null);

  // Compra del Club o de un paquete: el precio sale de los valores vigentes del
  // servidor (src/lib/compras.ts), nunca del body. Para el Club el producto es
  // la propia modalidad; para un paquete, el id que eligió en Tratamientos.
  let compra: Producto | null = null;
  if (cobroCompras && esMembresia) {
    compra = productoPorId(modalidad === PAQUETE_ID ? body?.producto : modalidad, precios);
    if (!compra || compra.modalidad !== modalidad)
      return json({ ok: false, error: 'Ese paquete no está disponible online. Escribile a Ceci por WhatsApp.' }, 400);
  }
  // Sesión de un tratamiento pagada COMPLETA (hasta 6 cuotas) en vez de la seña.
  // Es un turno normal (fecha, cupo, calendario); solo cambia cuánto se cobra.
  // El webhook la valida como la seña, contra precio_uyu (= el total).
  // Cómo se reserva el tratamiento (src/lib/compras.ts → modoReserva). El cliente
  // no lo elige: un pedido que no corresponde se rechaza.
  const modo = modalidad === SESION_ID ? modoReserva(precios, tratamientoElegido?.id) : 'sena';
  if (modo === 'total' && body?.cobro !== 'paquete')
    return json({ ok: false, error: 'Este tratamiento se reserva pagando el tratamiento completo.' }, 400);
  if (modo === 'sesion' && body?.cobro !== 'total')
    return json({ ok: false, error: 'Este tratamiento se reserva pagando la sesión completa.' }, 400);
  if (body?.cobro === 'paquete' && modo !== 'total')
    return json({ ok: false, error: 'Este tratamiento no se paga completo online. Elegí otra opción.' }, 400);

  // TRATAMIENTO COMPLETO (Sebas, 4-dic): se paga el paquete y se reserva la
  // primera sesión con día y hora. Es un turno (fecha, cupo, calendario) que
  // además es una compra: el webhook lo valida como la sesión completa, contra
  // precio_uyu (= el total del paquete por la vía elegida), y al pagarse crea el
  // plan con todas las sesiones (src/lib/compras-plan.ts).
  if (modo === 'total') {
    compra = paquetesDeTratamiento(precios, tratamientoElegido?.id).find((p) => p.id === body?.producto) ?? null;
    if (!compra) return json({ ok: false, error: 'Elegí el tratamiento completo que querés reservar.' }, 400);
    precioNum = montoPorVia(compra, body?.via === 'coordinar' ? 'transferencia' : 'mercadopago');
  }

  // Sesiones que agenda ahora (tratamiento completo): la 1 es fecha/hora; el
  // resto viene en body.sesiones. Hasta N (las del paquete), días distintos, en
  // orden y con la separación mínima del tratamiento. Las que no agende ahora
  // se coordinan después (Sebas, 5-dic: "agenda las que haya").
  let extras: { fecha: string; hora: string }[] = [];
  if (modo === 'total' && compra) {
    const lista: { fecha: string; hora: string }[] = (Array.isArray(body?.sesiones) ? body.sesiones : [])
      .map((x: any) => ({ fecha: typeof x?.fecha === 'string' ? x.fecha : '', hora: typeof x?.hora === 'string' ? x.hora : '' }))
      .filter((x: any) => x.fecha && x.hora);
    if (!lista.some((x) => x.fecha === fecha && x.hora === hora)) lista.unshift({ fecha, hora });
    lista.sort((a, b) => (a.fecha + a.hora < b.fecha + b.hora ? -1 : 1));
    const maxSes = sesionesDePaquete(compra.id) ?? 1;
    if (lista.length > maxSes)
      return json({ ok: false, error: `Este tratamiento tiene ${maxSes} sesiones: elegí hasta ${maxSes} días.` }, 400);
    const sep = frecuenciaDias(tratamientoElegido?.id);
    const ahoraUYiso2 = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
    for (let i = 0; i < lista.length; i++) {
      const s = lista[i];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s.fecha) || !/^\d{2}:\d{2}$/.test(s.hora))
        return json({ ok: false, error: 'Fecha u hora inválida.' }, 400);
      if (s.fecha < ahoraUYiso2.slice(0, 10)) return json({ ok: false, error: 'Una de las fechas ya pasó.' }, 400);
      if (i > 0 && diasEntre(lista[i - 1].fecha, s.fecha) < sep)
        return json({ ok: false, error: `Entre una sesión y la siguiente tiene que haber al menos ${sep} días.` }, 400);
    }
    // La sesión 1 (la que lleva el pago) es la primera en el tiempo.
    fecha = lista[0].fecha;
    hora = lista[0].hora;
    extras = lista.slice(1);
  }
  if (cobroCompras && modalidad === SESION_ID && body?.cobro === 'total') {
    compra = productoSesion(precios, tratamientoElegido?.id);
    if (!compra) return json({ ok: false, error: 'Esta sesión no se puede pagar completa online. Elegí la seña.' }, 400);
    // Transferencia: precio publicado (Ceci la confirma en el panel). Mercado
    // Pago: precio publicado + 10% (src/lib/compras.ts).
    precioNum = montoPorVia(compra, body?.via === 'coordinar' ? 'transferencia' : 'mercadopago');
  }

  // Camino de reserva: 'pagar' (MercadoPago, hold 30 min) o 'coordinar' (sin pago,
  // queda 'a_confirmar' con hold de 2 h para que Ceci la valide desde el panel).
  // 'credito': usa la seña a favor de un turno cancelado a tiempo (src/lib/creditos.ts).
  // La seña ya está cubierta: queda 'confirmada' al momento, como un pago online
  // (mail, WhatsApp y evento en el calendario de Ceci). Decisión de Sebas, 6-dic-2026.
  const via = body?.via === 'coordinar' ? 'coordinar' : body?.via === 'credito' ? 'credito' : 'pagar';
  const estadoInicial = via === 'pagar' ? 'pendiente_pago' : via === 'credito' ? 'confirmada' : 'a_confirmar';
  // Una compra no ocupa cupo: le damos más margen (3 días para transferir, 1 día
  // para terminar el pago) así no desaparece del panel antes de que Ceci la vea.
  const holdMin = compra && esMembresia ? (via === 'coordinar' ? 72 * 60 : 24 * 60) : via === 'coordinar' ? 120 : 30;
  const expira = new Date(Date.now() + holdMin * 60 * 1000).toISOString();
  const capSlug = requiereSede(modalidad) ? str(sede) : 'online';

  try {
    const sql = getSql();
    await ensureFranjas(sql);
    await ensureDuracionMin(sql);
    await ensureConfirmacion(sql);
    if (compra) await ensureCompras(sql);

    // Seña a favor: solo con la sesión de Mi cuenta abierta, en un turno con seña
    // y si la seña a favor alcanza. El monto lo decide el servidor, como siempre.
    let usoCredito: { id: string; monto: number; pacienteId: string } | null = null;
    if (via === 'credito') {
      if (!perfilActivo() || compra || esMembresia || modo !== 'sena' || extras.length || !(precioNum && precioNum > 0))
        return json({ ok: false, error: 'La seña a favor no se puede usar en este turno. Elegí otra forma de pago.' }, 400);
      await ensurePerfil(sql);
      await ensureCreditos(sql);
      await ensureGestion(sql);
      const p = await pacienteActual(sql, cookies);
      if (!p) return json({ ok: false, error: 'Tu sesión de Mi cuenta venció. Entrá de nuevo para usar tu seña a favor.' }, 400);
      const c = (await creditosDisponibles(sql, p.id)).filter((x) => x.monto >= (precioNum as number)).sort((a, b) => a.monto - b.monto)[0];
      if (!c) return json({ ok: false, error: 'No tenés una seña a favor que alcance para este turno. Elegí otra forma de pago.' }, 400);
      usoCredito = { id: c.id, monto: c.monto, pacienteId: p.id };
    }

    // Liberar cupos de reservas vencidas (auto-expiración, sin cron): tanto las de
    // pago (30 min) como las 'a confirmar' sin validar (2 h).
    await sql`
      update reservas set estado = 'expirada'
      where estado in ('pendiente_pago','a_confirmar') and expira_at is not null and expira_at < now()
    `;

    let sedeId: string | null = null;
    const nombreS = nombreSede(sede);
    if (nombreS) {
      const r = await sql`select id from sedes where nombre = ${nombreS} limit 1`;
      sedeId = r[0]?.id ? String(r[0].id) : null;
      if (requiereSede(modalidad) && !sedeId)
        return json({ ok: false, error: 'Elegí la sede (Montevideo o San José)' }, 400);
    }

    // Duración de la consulta: la fija Ceci en su horario semanal. Se copia a la
    // reserva para que el evento de Calendar quede del tamaño correcto.
    // duracionDeTurno también valida que el horario exista y no esté bloqueado:
    // sin esto, un POST directo podría reservar (y pagar) un turno inexistente.
    let duracionMin: number | null = null;
    if (!esMembresia) {
      const sedeKey = sedeId ?? 'online';
      duracionMin = await duracionDeTurno(sql, sedeKey, fecha, hora);
      if (duracionMin == null)
        return json({ ok: false, code: 'SLOT_TOMADO', error: 'Ese horario no está disponible. Elegí otro.' }, 409);
    }
    // Duración de cada sesión extra (también valida que el horario exista).
    const durExtras: (number | null)[] = [];
    for (const s of extras) {
      const d = await duracionDeTurno(sql, sedeId ?? 'online', s.fecha, s.hora);
      if (d == null)
        return json({ ok: false, code: 'SLOT_TOMADO', error: `El horario del ${labelFecha(s.fecha)} a las ${s.hora} h ya no está disponible. Elegí otro.` }, 409);
      durExtras.push(d);
    }

    // Tope de reservas sin resolver por teléfono (pago pendiente + a confirmar):
    // evita que un mismo número acapare cupos sin completar ninguno.
    const pendientes = await sql`
      select count(*)::int as n from reservas
      where telefono = ${telT} and estado in ('pendiente_pago','a_confirmar') and expira_at > now()
    `;
    if ((pendientes[0]?.n ?? 0) >= 3)
      return json({ ok: false, error: 'Ya tenés reservas sin confirmar. Completá el pago (o esperá) y probá de nuevo.' }, 429);

    // Tope de reservas 'a confirmar' SIMULTÁNEAS por sede (solo camino coordinar con
    // cupo): que las reservas sin pago no tapen la agenda entera de una sede.
    if (via === 'coordinar' && !esMembresia) {
      const cap = CAP_A_CONFIRMAR[capSlug] ?? 3;
      const sedeKeyCount = sedeId ?? 'online';
      const enSede = await sql`
        select count(*)::int as n from reservas
        where estado = 'a_confirmar' and (expira_at is null or expira_at > now())
          and coalesce(sede_id::text, 'online') = ${sedeKeyCount}
      `;
      if ((enSede[0]?.n ?? 0) >= cap)
        return json({ ok: false, error: 'Ahora mismo hay varias reservas sin confirmar en esta sede. Podés pagar online para asegurar tu cupo, o probá de nuevo más tarde.' }, 429);
    }

    try {
      const ins = await sql`
        insert into reservas
          (modalidad, sede_id, fecha, hora, nombre, telefono, email, precio_uyu, estado, expira_at, duracion_min)
        values
          (${modalidad}, ${sedeId}, ${esMembresia ? null : fecha}, ${esMembresia ? null : hora},
           ${nombreT}, ${telT}, ${emailT || null}, ${precioNum}, ${estadoInicial}, ${usoCredito ? null : expira}, ${duracionMin})
        returning id
      `;
      const reservaId = String(ins[0].id);

      if (usoCredito) {
        // La seña queda cubierta y la reserva, a nombre de su ficha.
        await sql`
          update reservas
             set sena_pagada = ${precioNum}, pagado = true, forma_pago = 'credito', paciente_id = ${usoCredito.pacienteId},
                 notas = ${`Usa su seña a favor ($${usoCredito.monto}) de un turno que canceló a tiempo.`}
           where id = ${reservaId}
        `;
        if (!(await usarCredito(sql, usoCredito.id, reservaId))) {
          // Otra reserva tomó esa seña a favor en el mismo momento: se deshace esta.
          await sql`delete from reservas where id = ${reservaId}`;
          return json({ ok: false, error: 'Tu seña a favor ya se usó en otra reserva. Elegí otra forma de pago.' }, 409);
        }
      }

      if (usoCredito) {
        // Confirmada al momento: mismos avisos que cuando entra un pago online.
        // Fuera de producción no se manda nada ni se toca el calendario de Ceci
        // (los previews comparten su calendario y su mail).
        const prod = process.env.VERCEL_ENV === 'production';
        if (prod) {
          const tk = (await sql`select token_gestion, duracion_min from reservas where id = ${reservaId}`) as any[];
          const token = tk[0]?.token_gestion ?? null;
          await notificarReservaConfirmada(
            {
              modalidad: servicioNombre,
              sede: nombreS,
              fechaLabel: labelFecha(fecha),
              hora,
              nombre: nombreT,
              telefono: telT,
              email: emailT || null,
              sena: precioNum,
              linkCambio: linkAutogestion(token),
            },
            { online: false, conCredito: true }
          );
          await enviarWhatsApp('confirmado', telT, {
            nombre: nombreT,
            servicio: servicioNombre,
            fechaLarga: fechaLarga(fecha),
            hora,
            sede: nombreS || null,
            token,
          });
          if (fecha && hora) {
            const durEv = tk[0]?.duracion_min != null ? Number(tk[0].duracion_min) : nombreS === 'Montevideo' ? 45 : 30;
            const ev = await crearEventoReserva({
              resumen: `${servicioNombre} — ${nombreT}`,
              descripcion: [
                `Servicio: ${servicioNombre}`,
                `Seña cubierta con su seña a favor ($${precioNum}) de un turno que canceló a tiempo.`,
                nombreS ? `Sede: ${sedeConDireccion(nombreS)}` : 'Online',
                `Cliente: ${nombreT}`,
                `WhatsApp: ${telT}`,
                emailT ? `Email: ${emailT}` : '',
              ].filter(Boolean).join('\n'),
              fecha,
              hora,
              duracionMin: durEv,
            });
            if (ev.ok && ev.eventId) {
              try {
                await ensureGoogleEventId(sql);
                await sql`update reservas set google_event_id = ${ev.eventId} where id = ${reservaId}`;
              } catch (e) {
                console.error('No se pudo guardar google_event_id:', e instanceof Error ? e.message : e);
              }
            }
          }
        }
        return json({ ok: true, id: reservaId, initPoint: null, via, confirmada: true, prueba: !prod });
      }

      // Sesiones 2..N del tratamiento completo: mismas condiciones que la 1
      // (estado, vencimiento), sin monto propio, atadas a ella por reserva_grupo.
      // Si alguna choca con otra reserva, se deshace todo el grupo.
      if (extras.length) {
        await ensureCompras(sql);
        await ensureGestion(sql);
        try {
          for (let i = 0; i < extras.length; i++) {
            await sql`
              insert into reservas
                (modalidad, sede_id, fecha, hora, nombre, telefono, email, precio_uyu, estado, expira_at, duracion_min, reserva_grupo, notas)
              values
                (${modalidad}, ${sedeId}, ${extras[i].fecha}, ${extras[i].hora}, ${nombreT}, ${telT}, ${emailT || null},
                 null, ${estadoInicial}, ${expira}, ${durExtras[i]}, ${reservaId},
                 ${`Sesión ${i + 2} de ${sesionesDePaquete(compra?.id) ?? '?'} · tratamiento completo${tratamientoNombre ? ': ' + tratamientoNombre : ''}`})
            `;
          }
        } catch (e: any) {
          await sql`delete from reservas where (id = ${reservaId} or reserva_grupo = ${reservaId}) and estado in ('pendiente_pago','a_confirmar')`;
          throw e;
        }
      }

      // Lo que se compró, a qué precio y en qué moneda: el webhook valida el pago
      // contra monto_esperado + moneda (precio_uyu queda null: no es una seña).
      // Excepción: la sesión completa guarda el total también en precio_uyu.
      const viaPago = via === 'coordinar' ? 'transferencia' : 'mercadopago';
      const montoEsperado = compra ? montoPorVia(compra, viaPago) : null;
      if (compra) {
        await ensureGestion(sql);
        await sql`
          update reservas
             set producto = ${compra.id}, producto_nombre = ${compra.nombre}, moneda = ${compra.moneda},
                 precio_lista = ${compra.monto}, monto_esperado = ${montoEsperado}, via_pago = ${viaPago},
                 total_acordado = ${montoEsperado}
           where id = ${reservaId}
        `;
      }

      // El tratamiento elegido queda en las notas de la reserva, que Ceci ve y
      // edita en el panel (Gestión). Nunca traba la reserva.
      if (tratamientoNombre) {
        try {
          await sql`update reservas set notas = ${'Tratamiento elegido en la web: ' + tratamientoNombre} where id = ${reservaId}`;
        } catch (e) {
          console.error('reservar → tratamiento en notas:', e instanceof Error ? e.message : e);
        }
      }

      // Ficha de la paciente: la vincula (o la crea). Nunca traba la reserva.
      try {
        await ensurePacientes(sql);
        await vincularPendientes(sql, reservaId);
        if (extras.length) {
          const hijas = (await sql`select id from reservas where reserva_grupo = ${reservaId}`) as any[];
          for (const h of hijas) await vincularPendientes(sql, String(h.id));
        }
      } catch (e) {
        console.error('reservar → ficha:', e instanceof Error ? e.message : e);
      }

      // Pago online con MercadoPago (solo en el camino 'pagar', si está configurado
      // y hay monto). En 'coordinar' no hay checkout: queda a confirmar por Ceci.
      let initPoint: string | null = null;
      if (via === 'pagar' && mpConfigurado() && (precioNum || (compra && montoEsperado))) {
        try {
          // Dominio canónico para back_urls y notification_url: el origin del request
          // puede ser un alias *.vercel.app o un preview (webhook inaccesible) o localhost.
          const origin = origenPublico(request.url);
          if (!process.env.PUBLIC_SITE_URL && !process.env.SITE_URL)
            console.warn('MP: PUBLIC_SITE_URL sin configurar, usando origin del request:', origin);
          // El título es lo que la paciente ve en el checkout y en el resumen de
          // MercadoPago: tiene que decir que es la SEÑA, no el total del servicio.
          const tituloItem =
            'Seña — ' +
            [
              servicioNombre,
              nombreS,
              esMembresia ? null : labelFecha(fecha),
              esMembresia ? null : hora ? `${hora} h` : null,
            ]
              .filter(Boolean)
              .join(' · ');
          const pref = compra?.modalidad === PAQUETE_ID && !esMembresia
            ? await crearPreferencia({
                // Tratamiento completo + primera sesión: turno con cupo (vence con
                // la reserva), hasta 6 cuotas.
                titulo: tituloItem.replace(
                  /^Seña — (Sesión de tratamiento: )?/,
                  `Tratamiento completo (${sesionesDePaquete(compra.id) ?? ''} sesiones) — `
                ),
                precio: precioNum as number,
                maxCuotas: MAX_CUOTAS,
                reservaId,
                origin,
                email: emailT || null,
                expiraIso: expira,
              })
            : compra?.modalidad === SESION_ID
            ? await crearPreferencia({
                // Sesión completa: turno con cupo (vence con la reserva), hasta 6 cuotas.
                titulo: tituloItem.replace(/^Seña — (Sesión de tratamiento: )?/, 'Sesión completa — '),
                precio: precioNum as number,
                maxCuotas: MAX_CUOTAS,
                reservaId,
                origin,
                email: emailT || null,
                expiraIso: expira,
              })
            : compra
            ? await crearPreferencia({
                // Compra: el total (no una seña), en su moneda y hasta 6 cuotas.
                // Sin vencimiento: no hay cupo que liberar.
                titulo: compra.nombre,
                precio: montoEsperado as number,
                moneda: compra.moneda,
                maxCuotas: MAX_CUOTAS,
                reservaId,
                origin,
                email: emailT || null,
              })
            : await crearPreferencia({
                titulo: tituloItem,
                precio: precioNum as number,
                // La seña va en un solo pago: en cuotas la financiación le
                // cuesta a Ceci y la seña no lleva recargo (Sebas, 25-nov).
                maxCuotas: 1,
                reservaId,
                origin,
                email: emailT || null,
                expiraIso: expira,
              });
          initPoint = pref.initPoint;
          await sql`update reservas set mp_preference_id = ${pref.id} where id = ${reservaId}`;
        } catch (e) {
          console.error('MP preferencia:', e instanceof Error ? e.message : e);
        }
      }

      // Aviso por email a Ceci y a la clienta. Fire-and-forget: la latencia de
      // Resend no debe demorar el redirect al checkout (notificarReserva nunca lanza).
      if (compra && esMembresia) {
        void notificarCompra(
          {
            producto: compra.nombre,
            nombre: nombreT,
            telefono: telT,
            email: emailT || null,
            monto: formatMonto(montoEsperado as number, compra.moneda),
            moneda: compra.moneda,
            via: viaPago,
            concepto: `${compra.modalidad === PAQUETE_ID ? 'Paquete' : 'Club'} ${nombreT}`,
            esPaquete: compra.modalidad === PAQUETE_ID,
          },
          { checkout: !!initPoint }
        );
      } else void notificarReserva({
        modalidad: servicioNombre,
        sede: nombreS,
        fechaLabel: esMembresia ? null : labelFecha(fecha),
        hora: esMembresia ? null : hora,
        nombre: nombreT,
        telefono: telT,
        email: emailT || null,
        pagoOnline: !!initPoint,
        via: via === 'credito' ? 'credito' : via,
        // La sesión completa no es una seña: el mail no habla de saldo.
        sena: compra ? null : precioNum,
        paquete:
          compra?.modalidad === PAQUETE_ID
            ? { nombre: compra.nombre, sesiones: sesionesDePaquete(compra.id), monto: precioNum }
            : null,
      });

      // Casilla opcional "quiero recibir las novedades" (desmarcada por defecto).
      // Mismo doble opt-in que en /blog: queda pendiente hasta que confirme
      // desde el mail. Un error acá nunca debe trabar la reserva.
      const emailNl = body?.newsletter === true ? normalizarEmail(emailT) : null;
      if (emailNl) {
        try {
          await ensureNewsletter(sql);
          await pedirSuscripcion(sql, emailNl, 'reserva', baseUrl(request));
        } catch (e) {
          console.error('newsletter desde reserva:', e instanceof Error ? e.message : e);
        }
      }

      return json({ ok: true, id: reservaId, initPoint, via });
    } catch (e: any) {
      // 23505 = unique_violation → el cupo ya fue tomado entre que eligió y confirmó
      if (e?.code === '23505' || String(e?.message ?? e).includes('reservas_slot_unico')) {
        return json(
          { ok: false, code: 'SLOT_TOMADO', error: extras.length ? 'Uno de los horarios que elegiste se ocupó recién. Revisalos y probá de nuevo.' : 'Ese horario se ocupó recién. Elegí otro.' },
          409
        );
      }
      throw e;
    }
  } catch (e) {
    // Log completo del lado servidor; al cliente solo un mensaje genérico
    // (no exponemos detalles de la base de datos ni del stack).
    console.error('POST /api/reservar:', e instanceof Error ? e.message : e);
    return json({ ok: false, error: 'No pudimos registrar la reserva. Probá de nuevo.' }, 500);
  }
};
