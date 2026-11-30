-- ============================================================
-- Formación: compras de cursos (dic-2026)
-- El código aplica esto solo, idempotente, vía ensureCursos() en
-- src/lib/cursos.ts. Este archivo queda como referencia/documentación.
-- Tabla nueva: no toca nada de lo existente.
--
-- Mercado Pago recibe external_reference = 'curso:<id>' y el webhook la
-- deriva a procesarPagoCurso(). Al aprobarse el pago, la alumna recibe su
-- link personal /formacion/acceso/<token_acceso>.
-- ============================================================
create table if not exists inscripciones_cursos (
  id uuid primary key default gen_random_uuid(),
  curso_id text not null,              -- id del catálogo (src/data/cursos.ts)
  curso_nombre text not null,          -- nombre al momento de comprar
  nombre text not null,
  email text not null,
  telefono text,
  monto_esperado numeric(10,2) not null, -- lo fija el servidor; el webhook valida contra esto
  moneda text not null default 'UYU',
  estado text not null default 'pendiente_pago', -- pendiente_pago | pagada | devuelta
  token_acceso text not null unique,   -- secreto del link de acceso (sin login)
  mp_preference_id text,
  mp_payment_id text,
  mp_estado text,
  mp_monto numeric(10,2),
  mp_cuotas integer,
  pagado_at timestamptz,
  acceso_enviado_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists inscripciones_cursos_email on inscripciones_cursos (lower(email));

-- Panel → Alumnas: accesos dados a mano por Ceci (transferencia, regalo).
alter table inscripciones_cursos add column if not exists forma_pago text not null default 'mercadopago';
alter table inscripciones_cursos add column if not exists nota text;
