/**
 * SEÑA A FAVOR (dic-2026, regla de Sebas)
 * =======================================
 * Si el paciente cancela su turno desde la web con la anticipación de la
 * política (24 h; 48 h en San José), la seña que había pagado no se pierde:
 * queda a favor para su próximo turno.
 *
 *  - Se crea al cancelar desde Mi cuenta o desde /mi-turno (src/lib/cancelar.ts).
 *    Una por reserva cancelada (`reserva_origen` única).
 *  - Se usa al reservar en /reservar con la sesión de Mi cuenta abierta: el turno
 *    queda "a confirmar" sin vencimiento, con la seña ya anotada, y Ceci lo
 *    confirma con un toque desde el panel (calendario, mails y WhatsApp salen
 *    como siempre al confirmar).
 *  - Está disponible si nunca se usó, o si el turno donde se usó terminó
 *    cancelado o vencido (por ejemplo, Ceci lo rechazó): así no hay que
 *    "devolverla" a mano.
 *  - Si un turno pagado con una seña a favor se cancela a tiempo, NO se crea otra:
 *    vuelve a quedar disponible la misma.
 */

export type Credito = { id: string; monto: number; desde: string };

export async function ensureCreditos(sql: any) {
  await sql`
    create table if not exists creditos_sena (
      id uuid primary key default gen_random_uuid(),
      paciente_id uuid not null references pacientes(id) on delete cascade,
      monto numeric(10,2) not null check (monto > 0),
      reserva_origen uuid unique references reservas(id) on delete set null,
      reserva_uso uuid references reservas(id) on delete set null,
      usado_at timestamptz,
      created_at timestamptz not null default now()
    )
  `;
  await sql`create index if not exists creditos_sena_paciente on creditos_sena (paciente_id)`;
  await sql`alter table creditos_sena enable row level security`;
}

/** Las señas a favor que el paciente puede usar ahora, la más vieja primero. */
export async function creditosDisponibles(sql: any, pacienteId: string): Promise<Credito[]> {
  const r = (await sql`
    select c.id, c.monto::float as monto, c.created_at::text as desde
      from creditos_sena c
      left join reservas u on u.id = c.reserva_uso
     where c.paciente_id = ${pacienteId}
       and (c.reserva_uso is null or u.id is null or u.estado::text in ('cancelada', 'expirada'))
     order by c.created_at
  `) as any[];
  return r.map((x) => ({ id: String(x.id), monto: Number(x.monto), desde: x.desde }));
}

export const totalCreditos = (cs: Credito[]) => cs.reduce((s, c) => s + c.monto, 0);

/** Deja la seña a favor por un turno cancelado a tiempo. Idempotente. */
export async function crearCredito(sql: any, d: { pacienteId: string; monto: number; reservaOrigen: string }) {
  if (!(d.monto > 0)) return;
  await sql`
    insert into creditos_sena (paciente_id, monto, reserva_origen)
    values (${d.pacienteId}, ${d.monto}, ${d.reservaOrigen})
    on conflict (reserva_origen) do nothing
  `;
}

/** Marca la seña a favor como usada en una reserva nueva. */
/** Marca la seña a favor como usada en esa reserva, solo si sigue disponible
 *  (atómico: dos reservas a la vez no pueden usar la misma). true si la tomó. */
export async function usarCredito(sql: any, creditoId: string, reservaId: string): Promise<boolean> {
  const r = (await sql`
    update creditos_sena c set reserva_uso = ${reservaId}, usado_at = now()
     where c.id = ${creditoId}
       and (c.reserva_uso is null
            or not exists (select 1 from reservas u where u.id = c.reserva_uso and u.estado::text not in ('cancelada', 'expirada')))
    returning c.id
  `) as any[];
  return r.length > 0;
}
