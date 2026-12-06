/**
 * CANCELAR UN TURNO DESDE MI CUENTA (dic-2026, pedido de Sebas)
 * =============================================================
 * El paciente cancela su propio turno con la misma regla de la política de
 * cancelación (src/data/pago.ts): hasta 24 h antes (48 h en San José). Una
 * reserva que todavía no está confirmada (a confirmar o esperando el pago) se
 * puede cancelar siempre.
 *
 * No se cancelan acá (se coordinan con Ceci):
 *  - compras (Club, paquetes): `producto` cargado;
 *  - las sesiones de un tratamiento completo agendado junto (`reserva_grupo`),
 *    porque el pago va en la primera.
 * Las sesiones de un plan pago SÍ: el turno vuelve a quedar disponible para
 * agendar desde "Mis tratamientos".
 *
 * La seña no se devuelve sola: a Ceci le llega el aviso con lo que había pagado
 * y lo coordina (devolución o dejarla para otro turno).
 *
 * Fuera de producción no borra el evento de Google Calendar ni manda mails: los
 * previews usan una copia de la base con los eventos reales de Ceci.
 */
import { horasHasta, NOMBRE_MODALIDAD, fechaLarga } from './reprogramar';
import { anticipacionH } from '../data/pago';
import { borrarEventoReserva } from './calendar';
import { notificarCancelacion } from './email';

export type MotivoNoCancela = 'pasado' | 'menos_24h' | 'compra' | 'tratamiento_completo' | 'estado';

export type TurnoCancelable = {
  estado: string;
  fecha: string | null;
  hora: string | null;
  sede?: string | null;
  producto?: string | null;
  en_grupo?: boolean | null;
};

/** ¿Lo puede cancelar el paciente desde su cuenta? Y si no, por qué. */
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

export async function cancelarPorPaciente(sql: any, reservaId: string, pacienteId: string):
  Promise<{ ok: true; prueba: boolean } | { ok: false; status: number; error: string }> {
  const rows = (await sql`
    select r.id, r.estado::text as estado, r.modalidad, r.fecha::text as fecha, to_char(r.hora,'HH24:MI') as hora,
           coalesce(s.nombre, '') as sede, r.producto, r.nombre, r.telefono, r.email, r.google_event_id,
           r.sena_pagada, pl.tratamiento as plan_tratamiento,
           (r.reserva_grupo is not null or exists (select 1 from reservas g where g.reserva_grupo = r.id)) as en_grupo
      from reservas r
      left join sedes s on s.id = r.sede_id
      left join planes pl on pl.id = r.plan_id
     where r.id = ${reservaId} and r.paciente_id = ${pacienteId}
  `) as any[];
  const r = rows[0];
  if (!r) return { ok: false, status: 404, error: 'No encontramos ese turno.' };
  const p = puedeCancelar({ ...r, sede: r.sede || null });
  if (!p.ok) return { ok: false, status: 409, error: motivoTexto(p.motivo, r.sede || null) };

  const hoy = new Date(Date.now() - 3 * 3600e3).toLocaleDateString('es-UY', { day: 'numeric', month: 'numeric', timeZone: 'UTC' });
  const nota = `Cancelado por el paciente desde Mi cuenta (${hoy}).`;
  // Se filtra por el estado leído: si Ceci lo tocó en el medio, no se pisa.
  const upd = (await sql`
    update reservas
       set estado = 'cancelada', recordatorio_at = null,
           notas = case when coalesce(btrim(notas), '') = '' then ${nota} else notas || chr(10) || ${nota} end
     where id = ${reservaId} and estado::text = ${r.estado}
     returning id
  `) as any[];
  if (!upd.length) return { ok: false, status: 409, error: 'El turno cambió mientras tanto. Recargá la página.' };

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
      sena: r.sena_pagada != null ? Number(r.sena_pagada) : null,
    }, { confirmado: r.estado === 'confirmada' });
  }
  return { ok: true, prueba };
}
