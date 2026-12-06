/**
 * CANCELAR UN TURNO (el paciente, desde Mi cuenta o desde el link del mail)
 * ========================================================================
 * Pedido de Sebas (dic-2026). El paciente cancela su propio turno con la misma
 * regla de la política de cancelación (src/data/pago.ts): hasta 24 h antes
 * (48 h en San José). Una reserva que todavía no está confirmada (a confirmar o
 * esperando el pago) se puede cancelar siempre.
 *
 * No se cancelan acá (se coordinan con Ceci):
 *  - compras (Club, paquetes): `producto` cargado;
 *  - las sesiones de un tratamiento completo agendado junto (`reserva_grupo`),
 *    porque el pago va en la primera.
 * Las sesiones de un plan pago SÍ: el turno vuelve a quedar para agendar desde
 * "Mis tratamientos".
 *
 * Seña: si había pagado seña, queda A FAVOR para su próximo turno (regla de
 * Sebas; ver src/lib/creditos.ts). Si el turno ya estaba pagado con una seña a
 * favor, esa misma vuelve a quedar disponible (no se crea otra).
 *
 * Fuera de producción no borra el evento de Google Calendar ni manda mails: los
 * previews usan una copia de la base con los eventos reales de Ceci.
 */
import { horasHasta, NOMBRE_MODALIDAD, fechaLarga } from './reprogramar';
import { anticipacionH } from '../data/pago';
import { borrarEventoReserva } from './calendar';
import { notificarCancelacion } from './email';
import { crearCredito, ensureCreditos } from './creditos';
import { vincularPendientes } from './pacientes';

export type MotivoNoCancela = 'pasado' | 'menos_24h' | 'compra' | 'tratamiento_completo' | 'estado';

export type TurnoCancelable = {
  estado: string;
  fecha: string | null;
  hora: string | null;
  sede?: string | null;
  producto?: string | null;
  en_grupo?: boolean | null;
};

/** ¿Lo puede cancelar el paciente desde la web? Y si no, por qué. */
export function puedeCancelar(t: TurnoCancelable): { ok: true } | { ok: false; motivo: MotivoNoCancela } {
  if (!['confirmada', 'a_confirmar', 'pendiente_pago'].includes(t.estado)) return { ok: false, motivo: 'estado' };
  if (t.producto) return { ok: false, motivo: 'compra' };
  if (t.en_grupo) return { ok: false, motivo: 'tratamiento_completo' };
  if (!t.fecha) return { ok: false, motivo: 'estado' };
  const horas = horasHasta(t.fecha, t.hora || '23:59');
  if (horas <= 0) return { ok: false, motivo: 'pasado' };
  if (t.estado === 'confirmada' && horas < anticipacionH(t.sede)) return { ok: false, motivo: 'menos_24h' };
  return { ok: true };
}

/** Texto para el paciente cuando no puede cancelar desde la web. */
export function motivoTexto(m: MotivoNoCancela, sede?: string | null): string {
  switch (m) {
    case 'menos_24h':
      return `Faltan menos de ${anticipacionH(sede)} horas: para cambiarlo o cancelarlo, escribile a Ceci por WhatsApp. Según la política de cancelación, la seña no se reintegra.`;
    case 'compra':
    case 'tratamiento_completo':
      return 'Es parte de un tratamiento que pagaste completo: para cancelarlo, escribile a Ceci por WhatsApp.';
    default:
      return 'Este turno no se puede cancelar desde acá. Escribile a Ceci por WhatsApp.';
  }
}

const COLUMNAS = `r.id, r.estado::text as estado, r.modalidad, r.fecha::text as fecha, to_char(r.hora,'HH24:MI') as hora,
  coalesce(s.nombre, '') as sede, r.producto, r.nombre, r.telefono, r.email, r.google_event_id,
  r.sena_pagada, r.forma_pago, r.paciente_id, pl.tratamiento as plan_tratamiento,
  (r.reserva_grupo is not null or exists (select 1 from reservas g where g.reserva_grupo = r.id)) as en_grupo`;

/** Lee el turno para cancelar: por su id + la ficha de la sesión, o por el código del link. */
async function leerTurno(sql: any, quien: { reservaId: string; pacienteId: string } | { token: string }) {
  if ('token' in quien) {
    // Una reserva hecha sin cuenta puede no tener ficha todavía: la buscamos
    // para que la seña a favor quede a su nombre.
    const r0 = (await sql`select id from reservas where token_gestion = ${quien.token}`) as any[];
    if (!r0[0]) return null;
    try { await vincularPendientes(sql, String(r0[0].id)); } catch { /* sigue sin ficha */ }
    const r = (await sql.query(
      `select ${COLUMNAS} from reservas r left join sedes s on s.id = r.sede_id left join planes pl on pl.id = r.plan_id
        where r.token_gestion = $1`,
      [quien.token]
    )) as any[];
    return r[0] ?? null;
  }
  const r = (await sql.query(
    `select ${COLUMNAS} from reservas r left join sedes s on s.id = r.sede_id left join planes pl on pl.id = r.plan_id
      where r.id = $1 and r.paciente_id = $2`,
    [quien.reservaId, quien.pacienteId]
  )) as any[];
  return r[0] ?? null;
}

export async function cancelarPorPaciente(
  sql: any,
  quien: { reservaId: string; pacienteId: string } | { token: string }
): Promise<{ ok: true; prueba: boolean; credito: number | null } | { ok: false; status: number; error: string }> {
  await ensureCreditos(sql);
  const r = await leerTurno(sql, quien);
  if (!r) return { ok: false, status: 404, error: 'No encontramos ese turno.' };
  const p = puedeCancelar({ ...r, sede: r.sede || null });
  if (!p.ok) return { ok: false, status: 409, error: motivoTexto(p.motivo, r.sede || null) };

  const hoy = new Date(Date.now() - 3 * 3600e3).toLocaleDateString('es-UY', { day: 'numeric', month: 'numeric', timeZone: 'UTC' });
  const sena = r.estado === 'confirmada' && r.sena_pagada != null ? Number(r.sena_pagada) : 0;
  const conCreditoNuevo = sena > 0 && r.forma_pago !== 'credito' && !!r.paciente_id;
  const nota = `Cancelado por el paciente desde ${'token' in quien ? 'el link del mail' : 'Mi cuenta'} (${hoy}).` +
    (sena > 0 ? ` La seña de $${sena} queda a favor para su próximo turno.` : '');
  // Se filtra por el estado leído: si Ceci lo tocó en el medio, no se pisa.
  const upd = (await sql`
    update reservas
       set estado = 'cancelada', recordatorio_at = null,
           notas = case when coalesce(btrim(notas), '') = '' then ${nota} else notas || chr(10) || ${nota} end
     where id = ${r.id} and estado::text = ${r.estado}
     returning id
  `) as any[];
  if (!upd.length) return { ok: false, status: 409, error: 'El turno cambió mientras tanto. Recargá la página.' };

  // La seña queda a favor (la de un turno pagado con seña a favor se libera sola).
  if (conCreditoNuevo) await crearCredito(sql, { pacienteId: r.paciente_id, monto: sena, reservaOrigen: r.id });

  const prueba = process.env.VERCEL_ENV !== 'production';
  if (!prueba) {
    if (r.google_event_id) {
      try { await borrarEventoReserva(r.google_event_id); } catch { /* el turno ya quedó cancelado */ }
    }
    const servicio = r.plan_tratamiento ? `Sesión de ${r.plan_tratamiento}` : (NOMBRE_MODALIDAD[r.modalidad] ?? 'Consulta');
    await notificarCancelacion({
      modalidad: r.modalidad === 'manual' ? 'Consulta' : servicio,
      sede: r.sede || null,
      fechaLabel: fechaLarga(r.fecha),
      hora: r.hora,
      nombre: r.nombre,
      telefono: r.telefono,
      email: r.email,
      sena: sena || null,
    }, { confirmado: r.estado === 'confirmada', aFavor: sena > 0 && !!r.paciente_id });
  }
  return { ok: true, prueba, credito: sena > 0 ? sena : null };
}
