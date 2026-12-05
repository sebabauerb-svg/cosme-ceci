/**
 * SESIONES DE UN TRATAMIENTO COMPLETO
 * ===================================
 * Al reservar un tratamiento de varias sesiones (src/lib/compras.ts →
 * modoReserva 'total'), la paciente paga el paquete y agenda las sesiones que
 * haya disponibles. La sesión 1 es la reserva que lleva el pago; las 2..N son
 * reservas con `reserva_grupo` = id de la sesión 1. Todo el grupo se confirma,
 * vence o se cancela junto. Cada sesión tiene su propio link /mi-turno, así la
 * paciente cambia cualquiera sola (misma regla de 24/48 h que cualquier turno).
 */
import { crearEventoReserva } from './calendar';
import { ensureGoogleEventId } from './db';
import { sedeConDireccion } from '../data/sedes';

export type SesionGrupo = {
  id: string;
  fecha: string;
  hora: string;
  duracion_min: number | null;
  token_gestion: string | null;
};

/**
 * Confirma las sesiones 2..N del grupo (las que siguen pendientes o vencidas).
 * Una que choca con otra reserva (su cupo se ocupó mientras vencía) no se
 * confirma y vuelve en `fallidas`, para avisar a Ceci. Nunca lanza.
 */
export async function confirmarSesionesDelGrupo(
  sql: any,
  reservaId: string,
  opts: { pagado: boolean; formaPago: string | null }
): Promise<{ confirmadas: SesionGrupo[]; fallidas: { fecha: string; hora: string }[] }> {
  const confirmadas: SesionGrupo[] = [];
  const fallidas: { fecha: string; hora: string }[] = [];
  try {
    const hijas = (await sql`
      select id, fecha::text as fecha, to_char(hora,'HH24:MI') as hora
        from reservas
       where reserva_grupo = ${reservaId} and estado in ('pendiente_pago','a_confirmar','expirada')
       order by fecha, hora
    `) as any[];
    for (const h of hijas) {
      try {
        const r = (await sql`
          update reservas
             set estado = 'confirmada', expira_at = null,
                 pagado = ${opts.pagado}, forma_pago = coalesce(forma_pago, ${opts.formaPago})
           where id = ${h.id} and estado in ('pendiente_pago','a_confirmar','expirada')
           returning id, fecha::text as fecha, to_char(hora,'HH24:MI') as hora, duracion_min, token_gestion
        `) as any[];
        if (r.length)
          confirmadas.push({
            id: String(r[0].id),
            fecha: r[0].fecha,
            hora: r[0].hora,
            duracion_min: r[0].duracion_min != null ? Number(r[0].duracion_min) : null,
            token_gestion: r[0].token_gestion ?? null,
          });
      } catch (e: any) {
        if (e?.code === '23505' || String(e?.message ?? e).includes('reservas_slot_unico')) {
          fallidas.push({ fecha: h.fecha, hora: h.hora });
        } else {
          console.error('Grupo de sesiones: no se pudo confirmar', h.id, e instanceof Error ? e.message : e);
          fallidas.push({ fecha: h.fecha, hora: h.hora });
        }
      }
    }
  } catch (e) {
    console.error('Grupo de sesiones:', e instanceof Error ? e.message : e);
  }
  return { confirmadas, fallidas };
}

/** Todas las sesiones confirmadas del grupo (la 1 incluida), en orden. */
export async function sesionesDelGrupo(sql: any, reservaId: string): Promise<SesionGrupo[]> {
  try {
    const r = (await sql`
      select id, fecha::text as fecha, to_char(hora,'HH24:MI') as hora, duracion_min, token_gestion
        from reservas
       where (id = ${reservaId} or reserva_grupo = ${reservaId}) and estado = 'confirmada' and fecha is not null
       order by fecha, hora
    `) as any[];
    return r.map((x) => ({
      id: String(x.id),
      fecha: x.fecha,
      hora: x.hora,
      duracion_min: x.duracion_min != null ? Number(x.duracion_min) : null,
      token_gestion: x.token_gestion ?? null,
    }));
  } catch {
    return [];
  }
}

/** Eventos del calendario de Ceci para las sesiones 2..N. Nunca lanza. */
export async function eventosDelGrupo(
  sql: any,
  sesiones: SesionGrupo[],
  d: { servicio: string; nombre: string; telefono: string; email?: string | null; sede: string | null; total: number | null }
) {
  for (let i = 0; i < sesiones.length; i++) {
    const s = sesiones[i];
    try {
      const ev = await crearEventoReserva({
        resumen: `${d.servicio} — ${d.nombre}`,
        descripcion: [
          `Servicio: ${d.servicio} (tratamiento completo pago, sesión ${i + 2}${d.total ? ` de ${d.total}` : ''})`,
          d.sede ? `Sede: ${sedeConDireccion(d.sede)}` : 'Online',
          `Cliente: ${d.nombre}`,
          `WhatsApp: ${d.telefono}`,
          d.email ? `Email: ${d.email}` : '',
        ].filter(Boolean).join('\n'),
        fecha: s.fecha,
        hora: s.hora,
        duracionMin: s.duracion_min ?? (d.sede === 'Montevideo' ? 45 : 30),
      });
      if (ev.ok && ev.eventId) {
        await ensureGoogleEventId(sql);
        await sql`update reservas set google_event_id = ${ev.eventId} where id = ${s.id}`;
      }
    } catch (e) {
      console.error('Grupo de sesiones: evento', s.id, e instanceof Error ? e.message : e);
    }
  }
}

/** Cancela las sesiones 2..N del grupo que estén en los estados dados. */
export async function cancelarGrupo(sql: any, reservaId: string, estados: string[]) {
  try {
    await sql`update reservas set estado = 'cancelada' where reserva_grupo = ${reservaId} and estado = any(${estados}::reserva_estado[])`;
  } catch (e) {
    console.error('Grupo de sesiones: cancelar', reservaId, e instanceof Error ? e.message : e);
  }
}
