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

-- Mi cuenta → Mis cursos (dic-2026): cada compra pagada queda en la ficha de la
-- alumna (se crea con origen 'formacion' si no era paciente) y se guarda el
-- avance por módulo. Lo aplica ensureCursos().
alter table pacientes add column if not exists origen text;
alter table inscripciones_cursos add column if not exists paciente_id uuid references pacientes(id) on delete set null;
create index if not exists inscripciones_cursos_paciente on inscripciones_cursos (paciente_id);
create table if not exists progreso_cursos (
  paciente_id uuid not null references pacientes(id) on delete cascade,
  curso_id text not null,          -- id del curso (src/data/cursos.ts)
  clase_id text not null,          -- Clase.id del módulo (estable)
  completado_at timestamptz not null default now(),
  primary key (paciente_id, curso_id, clase_id)
);
alter table progreso_cursos enable row level security;

-- Lectura y video de cada módulo, editables en /admin → Cursos (dic-2026).
-- Sin fila, el módulo usa el borrador de src/data/cursos-lectura.ts.
create table if not exists contenido_cursos (
  curso_id text not null,
  clase_id text not null,
  texto text,
  video_url text,
  updated_at timestamptz not null default now(),
  primary key (curso_id, clase_id)
);
alter table contenido_cursos enable row level security;
