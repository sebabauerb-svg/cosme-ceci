-- ============================================================
-- Tratamiento completo con todas sus sesiones agendadas (dic-2026)
-- El código aplica esto solo, idempotente, vía ensureCompras() en
-- src/lib/db.ts. Este archivo queda como referencia/documentación.
-- Solo AGREGA: no borra ni cambia nada de lo existente.
--
-- Al reservar un tratamiento de varias sesiones, la paciente paga el paquete
-- y agenda las sesiones que haya disponibles. La sesión 1 es la reserva que
-- lleva el pago (producto 'paqueteN:<id>', precio_uyu = total). Las sesiones
-- 2..N son reservas normales con reserva_grupo = id de la sesión 1: se
-- confirman, vencen o se cancelan junto con ella.
-- ============================================================

alter table reservas add column if not exists reserva_grupo uuid;
create index if not exists reservas_grupo on reservas (reserva_grupo) where reserva_grupo is not null;
