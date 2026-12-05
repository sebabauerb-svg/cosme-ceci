-- ============================================================
-- Cobro de cada tratamiento editable desde /admin → Precios (dic-2026)
-- El código aplica esto solo, idempotente, vía ensurePrecios() en
-- src/lib/db.ts. Este archivo queda como referencia/documentación.
-- Solo AGREGA columnas: no borra ni cambia nada de lo existente.
--
--   sena:      seña para reservar ese tratamiento; NULL = la general ($700).
--              (la columna existía desde nov-2026; se repite por completitud)
--   paquete12: valor del paquete de 12 sesiones; NULL = el valor del código
--              (src/data/tratamientos.ts), 0 = sin paquete de 12.
--   modo:      cómo se reserva el tratamiento con el cobro online prendido:
--              'sena'   = seña + una sesión
--              'total'  = tratamiento completo (paquete) + todas las sesiones
--              'sesion' = la sesión completa
--              NULL     = automático (src/lib/compras.ts → modoReserva)
-- Filas guardadas antes de esto quedan con NULL = mismo comportamiento que hoy.
-- ============================================================

alter table precios add column if not exists sena integer check (sena is null or sena between 0 and 1000000);
alter table precios add column if not exists paquete12 integer check (paquete12 is null or paquete12 between 0 and 1000000);
alter table precios add column if not exists modo text check (modo is null or modo in ('sena','total','sesion'));
