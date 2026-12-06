-- Portal de pacientes (dic-2026). Referencia: lo aplica ensurePortal() en src/lib/db.ts.
alter table pacientes add column if not exists portal_consentimiento_at timestamptz;
alter table pacientes add column if not exists portal_aviso_at timestamptz;

alter table registros_piel add column if not exists tipo text not null default 'registro';
alter table registros_piel add column if not exists reserva_id uuid references reservas(id) on delete set null;
alter table registros_piel add column if not exists reacciones text[];
alter table registros_piel add column if not exists reacciones_texto text;
alter table registros_piel add column if not exists adherencia text;
alter table registros_piel add column if not exists adherencia_texto text;
-- Los registros viejos quedan como vistos; los nuevos entran sin ver.
alter table registros_piel add column if not exists visto_at timestamptz default now();
alter table registros_piel alter column visto_at drop default;

create table if not exists mensajes_paciente (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid not null references pacientes(id) on delete cascade,
  autor text not null check (autor in ('paciente', 'ceci')),
  texto text not null,
  plan_id uuid references planes(id) on delete set null,
  leido_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists mensajes_paciente_ficha on mensajes_paciente (paciente_id, created_at desc);
alter table mensajes_paciente enable row level security;

alter table fotos add column if not exists origen text not null default 'ceci';
alter table fotos add column if not exists registro_id uuid references registros_piel(id) on delete cascade;
alter table fotos add column if not exists mensaje_id uuid references mensajes_paciente(id) on delete cascade;
