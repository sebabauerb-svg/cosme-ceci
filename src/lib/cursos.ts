/**
 * Formación: compra de cursos por Mercado Pago y envío del acceso.
 *
 * Interruptor: FORMACION_ACTIVA (apagado = la sección se ve como "próximamente",
 * no aparece en el menú y el servidor no cobra nada).
 *
 * Una compra es una fila de `inscripciones_cursos`. A Mercado Pago le pasamos
 * external_reference = 'curso:<id>' para que el webhook la distinga de las
 * reservas (que usan el uuid pelado). Al aprobarse el pago, la alumna recibe un
 * mail con su link personal /formacion/acceso/<token> (sin login).
 */
import { randomBytes } from 'node:crypto';
import { mismoMonto, formatMonto } from './compras';
import { alertarPagoSinTurno, notificarCursoPagado } from './email';

export const PREFIJO_REF = 'curso:';

export function formacionActiva(): boolean {
  const v = String(process.env.FORMACION_ACTIVA ?? '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'si' || v === 'sí' || v === 'on';
}

export const nuevoToken = () => randomBytes(24).toString('base64url');

export async function ensureCursos(sql: any) {
  await sql`
    create table if not exists inscripciones_cursos (
      id uuid primary key default gen_random_uuid(),
      curso_id text not null,
      curso_nombre text not null,
      nombre text not null,
      email text not null,
      telefono text,
      monto_esperado numeric(10,2) not null,
      moneda text not null default 'UYU',
      estado text not null default 'pendiente_pago',
      token_acceso text not null unique,
      mp_preference_id text,
      mp_payment_id text,
      mp_estado text,
      mp_monto numeric(10,2),
      mp_cuotas integer,
      pagado_at timestamptz,
      acceso_enviado_at timestamptz,
      created_at timestamptz not null default now()
    )
  `;
  await sql`create index if not exists inscripciones_cursos_email on inscripciones_cursos (lower(email))`;
  // Cómo pagó: 'mercadopago' (web) o 'manual' (acceso que da Ceci desde el panel:
  // transferencia, regalo). Las de antes de esta columna son todas de Mercado Pago.
  await sql`alter table inscripciones_cursos add column if not exists forma_pago text not null default 'mercadopago'`;
  await sql`alter table inscripciones_cursos add column if not exists nota text`;
}

export const linkAcceso = (origin: string, token: string) => `${origin}/formacion/acceso/${token}`;

/**
 * Webhook de Mercado Pago para una referencia 'curso:<id>'. Valida monto y
 * moneda contra lo que fijó el servidor; idempotente (manda el acceso una vez).
 */
export async function procesarPagoCurso(sql: any, pago: any, paymentId: string, ref: string, origin: string) {
  const id = ref.slice(PREFIJO_REF.length);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  await ensureCursos(sql);
  const rows = (await sql`select * from inscripciones_cursos where id = ${id}`) as any[];
  const ins = rows[0];
  if (!ins) return;

  const estado: string = pago.status;
  const pagado = typeof pago.transaction_amount === 'number' ? pago.transaction_amount : null;
  const cuotas = Number.isInteger(pago.installments) ? Number(pago.installments) : null;

  if (estado !== 'approved') {
    if (estado === 'refunded' || estado === 'charged_back') {
      // Devolución: se corta el acceso.
      const upd = (await sql`
        update inscripciones_cursos set estado = 'devuelta', mp_estado = ${estado}
         where id = ${id} and estado = 'pagada' and mp_payment_id = ${paymentId}
         returning id
      `) as any[];
      if (upd.length) {
        await alertarPagoSinTurno({
          motivo: `Se devolvió el pago del curso "${ins.curso_nombre}" (o hubo un contracargo). Su acceso quedó desactivado.`,
          paymentId,
          reservaId: id,
          nombre: ins.nombre,
          telefono: ins.telefono ?? '',
          email: ins.email,
          monto: pagado,
        });
      }
      return;
    }
    await sql`
      update inscripciones_cursos set mp_payment_id = ${paymentId}, mp_estado = ${estado}
       where id = ${id} and estado = 'pendiente_pago'
    `;
    return;
  }

  const esperado = Number(ins.monto_esperado);
  const ok = pagado != null && mismoMonto(pagado, esperado) && (pago.currency_id ?? 'UYU') === ins.moneda;
  if (!ok) {
    console.error(`MP webhook: curso con monto distinto (esperado ${esperado}, pagado ${pagado}) inscripción ${id}`);
    await sql`
      update inscripciones_cursos set mp_payment_id = ${paymentId}, mp_estado = 'approved_monto_distinto', mp_monto = ${pagado}
       where id = ${id}
    `;
    await alertarPagoSinTurno({
      motivo: `Pago del curso "${ins.curso_nombre}" por ${pagado ?? '?'} ${pago.currency_id ?? '?'}, pero el precio registrado es ${esperado} ${ins.moneda}. NO se envió el acceso.`,
      paymentId,
      reservaId: id,
      nombre: ins.nombre,
      telefono: ins.telefono ?? '',
      email: ins.email,
      monto: pagado,
    });
    return;
  }

  const upd = (await sql`
    update inscripciones_cursos
       set estado = 'pagada', mp_payment_id = ${paymentId}, mp_estado = 'approved',
           mp_monto = ${pagado}, mp_cuotas = ${cuotas}, pagado_at = now()
     where id = ${id} and estado = 'pendiente_pago'
     returning token_acceso
  `) as any[];
  if (!upd.length) return;

  const enviado = await notificarCursoPagado({
    curso: ins.curso_nombre,
    nombre: ins.nombre,
    email: ins.email,
    telefono: ins.telefono,
    monto: formatMonto(pagado as number, ins.moneda),
    cuotas,
    link: linkAcceso(origin, upd[0].token_acceso),
  });
  if (enviado) await sql`update inscripciones_cursos set acceso_enviado_at = now() where id = ${id}`;
}
