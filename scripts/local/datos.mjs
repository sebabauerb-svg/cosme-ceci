// `npm run dev:local:datos`: carga pacientes, turnos, registros y cursos de EJEMPLO en
// la base local (con `npm run dev:local` prendido). Borra lo que hubiera antes.
// Antes de correrlo, abrí una vez /admin y /mi-cuenta para que se creen las tablas.
import crypto from 'node:crypto';
const PUERTO = process.env.LOCAL_DB_PORT || '5544';
const BASE = process.env.LOCAL_SITE || 'http://localhost:4321';
async function consulta(query, params) {
  const r = await fetch(`http://127.0.0.1:${PUERTO}/sql`, { method: 'POST', body: JSON.stringify({ query, params }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.message + ' → ' + query.slice(0, 80));
  return j.rows.map((fila) => Object.fromEntries(fila.map((v, i) => [j.fields[i].name, v])));
}
// Mismo uso que el `sql` de Neon: sql`select ... ${valor}`.
const sql = (partes, ...vals) => consulta(
  partes.reduce((a, p, i) => a + p + (i < vals.length ? '$' + (i + 1) : ''), ''),
  vals.map((v) => (v === null || v === undefined ? null : Array.isArray(v) ? '{' + v.map((x) => '"' + String(x).replace(/"/g, '\\"') + '"').join(',') + '}' : typeof v === 'boolean' ? String(v) : String(v))),
);
// Que existan todas las tablas: las crean las páginas y las APIs del panel al usarse.
import fs from 'node:fs';
const clave = fs.readFileSync(new URL('../../.local-dev/clave-panel.txt', import.meta.url), 'utf8').trim();
const login = await fetch(BASE + '/api/admin/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: clave }) });
const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
if (!login.ok || !cookie) throw new Error(`No pude entrar al panel local en ${BASE}. ¿Está prendido "npm run dev:local"? (si usa otro puerto: LOCAL_SITE=http://localhost:4322)`);
for (const ruta of ['/mi-cuenta', '/api/admin/pacientes', '/api/admin/gestion', '/api/admin/compras', '/api/admin/alumnas',
  '/api/admin/portal?pendientes=1', '/api/admin/suscriptoras', '/api/admin/horario', '/api/admin/testimonios', '/api/admin/negocio']) {
  await fetch(BASE + ruta, { headers: { cookie } }).catch(() => {});
}
const d = (n) => new Date(Date.now() - 3 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const [mvd] = await sql`select id from sedes where nombre = 'Montevideo'`;
const [sj] = await sql`select id from sedes where nombre = 'San José'`;
await sql`delete from pacientes`; await sql`delete from reservas`; await sql`delete from inscripciones_cursos`; await sql`delete from horario_semanal`;
for (const dia of [1,2,3,4,5]) {
  await sql`insert into horario_semanal (sede_id, dia_semana, hora_desde, hora_hasta, duracion_min) values (${mvd.id}, ${dia}, '10:00', '17:00', 60)`;
  await sql`insert into horario_semanal (sede_id, dia_semana, hora_desde, hora_hasta, duracion_min) values (null, ${dia}, '18:00', '20:00', 30)`;
}
await sql`insert into horario_semanal (sede_id, dia_semana, hora_desde, hora_hasta, duracion_min) values (${sj.id}, 6, '09:00', '13:00', 60)`;
const pac = async (nombre, email, tel, extra = {}) => (await sql`
  insert into pacientes (nombre, email, telefono, tel_norm, email_norm, consentimiento_fecha, registro_consentimiento_at, portal_consentimiento_at, origen, motivo)
  values (${nombre}, ${email}, ${tel}, ${tel.replace(/\D/g,'')}, ${email.toLowerCase()}, ${extra.cons ?? d(-120)}, ${extra.reg ?? null}, ${extra.portal ?? null}, ${extra.origen ?? null}, ${extra.motivo ?? null})
  returning id`)[0].id;
const res = async (o) => (await sql`
  insert into reservas (modalidad, sede_id, fecha, hora, nombre, telefono, email, precio_uyu, estado, paciente_id, plan_id, tratamientos, indicaciones, evolucion, hizo, proxima_fecha, pagado, sena_pagada, total_acordado, forma_pago, atencion_at, created_at)
  values (${o.modalidad ?? 'presencial'}, ${o.sede === undefined ? mvd.id : o.sede}, ${o.fecha}, ${o.hora ?? '10:00'}, ${o.nombre}, ${o.tel ?? '099111222'}, ${o.email ?? null}, ${o.precio ?? 700}, ${o.estado ?? 'confirmada'}, ${o.pac ?? null}, ${o.plan ?? null},
    ${o.trat ? JSON.stringify(o.trat) : null}::jsonb, ${o.ind ?? null}, ${o.evo ?? null}, ${o.hizo ?? null}, ${o.prox ?? null}, ${o.pagado ?? true}, ${o.sena ?? 700}, ${o.total ?? 1800}, ${o.forma ?? 'mercadopago'}, ${o.atendida ? o.fecha + 'T15:00:00Z' : null}, ${(o.creada ?? o.fecha) + 'T12:00:00Z'})
  returning id`)[0].id;

// --- Ana: paciente con historia completa ---
const ana = await pac('Ana Prueba', 'ana@resend.dev', '099 111 222', { reg: d(-100) + 'T12:00:00Z', portal: d(-30) + 'T12:00:00Z', motivo: 'Piel reactiva y deshidratada' });
const [plan] = await sql`insert into planes (paciente_id, tratamiento_id, tratamiento, sesiones, frecuencia, inicio, estado, habilitado_at, habilitado_por)
  values (${ana}, 'hidratacion-profunda', 'Hidratación profunda', 6, 'cada 2 semanas', ${d(-60)}, 'en_curso', now(), 'ceci') returning id`;
await res({ nombre: 'Ana Prueba', email: 'ana@resend.dev', pac: ana, fecha: d(-100), atendida: true, ind: 'Limpieza suave mañana y noche. Protector solar todos los días, aunque esté nublado.\nSuspendé el exfoliante por dos semanas.', evo: 'Barrera comprometida.' });
const s1 = await res({ nombre: 'Ana Prueba', email: 'ana@resend.dev', pac: ana, plan: plan.id, modalidad: 'sesion', fecha: d(-60), atendida: true, trat: [{ id: 'hidratacion-profunda', nombre: 'Hidratación profunda', sesion: 1, de: 6 }], ind: 'Hidratante con ceramidas a la noche. Nada de retinol esta semana.', forma: 'paquete', total: 0, sena: 0 });
await res({ nombre: 'Ana Prueba', email: 'ana@resend.dev', pac: ana, plan: plan.id, modalidad: 'sesion', fecha: d(-45), atendida: true, trat: [{ id: 'hidratacion-profunda', nombre: 'Hidratación profunda', sesion: 2, de: 6 }], ind: 'Seguimos igual. Podés sumar el sérum de vitamina C a la mañana, día por medio.', forma: 'paquete', total: 0, sena: 0 });
const s3 = await res({ nombre: 'Ana Prueba', email: 'ana@resend.dev', pac: ana, plan: plan.id, modalidad: 'sesion', fecha: d(-6), atendida: true, trat: [{ id: 'hidratacion-profunda', nombre: 'Hidratación profunda', sesion: 3, de: 6 }], ind: 'Vitamina C todas las mañanas. Volvé al exfoliante suave una vez por semana.', prox: d(9), forma: 'paquete', total: 0, sena: 0 });
await res({ nombre: 'Ana Prueba', email: 'ana@resend.dev', pac: ana, modalidad: 'virtual', sede: null, fecha: d(20), hora: '18:30', precio: 700 });
const prods = [{ momento: 'Mañana y noche', paso: 'Limpieza', producto: 'Gel limpiador suave' }, { momento: 'Mañana', paso: 'Sérum', producto: 'Vitamina C 10%' }, { momento: 'Mañana', paso: 'Protector solar', producto: 'FPS 50 fluido' }, { momento: 'Noche', paso: 'Hidratante', producto: 'Crema con ceramidas' }];
const reg = (fecha, nota, sens, tipo = 'registro', extra = {}) => sql`
  insert into registros_piel (paciente_id, fecha, nota, sensaciones, objetivos, productos, cambios, habitos, tipo, reserva_id, reacciones, adherencia, visto_at, created_at)
  values (${ana}, ${fecha}, ${nota}, ${sens}, ${['Hidratación']}, ${JSON.stringify(tipo === 'registro' ? prods.slice(0, extra.np ?? 4) : [])}::jsonb, ${extra.cambios ?? null}, ${[]}, ${tipo}, ${extra.reserva ?? null}, ${extra.reac ?? null}, ${extra.adh ?? null}, ${extra.visto === false ? null : fecha + 'T20:00:00Z'}, ${fecha + 'T15:00:00Z'})`;
await reg(d(-100), 2, ['Tirante', 'Sensible o me arde'], 'registro', { np: 2 });
await reg(d(-58), 3, ['Tirante'], 'checkin', { reserva: s1, reac: ['Enrojecimiento'], adh: 'Casi todas' });
await reg(d(-40), 3, ['Opaca'], 'registro', { np: 3, cambios: 'Dejé el exfoliante fuerte.' });
await reg(d(-20), 4, ['La siento bien'], 'registro', {});
await reg(d(-4), 4, ['La siento bien'], 'checkin', { reserva: s3, reac: ['Nada fuera de lo esperado'], adh: 'Sí, todas', visto: false });
await sql`insert into mensajes_paciente (paciente_id, autor, texto, created_at, leido_at) values (${ana}, 'paciente', 'Hola Ceci, ¿puedo usar la vitamina C si tomé sol el fin de semana?', now() - interval '2 days', now() - interval '1 day')`;
await sql`insert into mensajes_paciente (paciente_id, autor, texto, created_at) values (${ana}, 'ceci', 'Hola Ana! Sí, sin problema. Reforzá el protector y contame cómo la sentís.', now() - interval '1 day')`;
await sql`insert into inscripciones_cursos (curso_id, curso_nombre, nombre, email, monto_esperado, estado, token_acceso, pagado_at, paciente_id, mp_monto)
  values ('aprende-a-ver-tu-ser', 'Aprende a Ver tu Ser', 'Ana Prueba', 'ana@resend.dev', 1800, 'pagada', ${crypto.randomBytes(24).toString('base64url')}, now() - interval '10 days', ${ana}, 1800)`;
await sql`insert into progreso_cursos (paciente_id, curso_id, clase_id) values (${ana}, 'aprende-a-ver-tu-ser', 'm1'), (${ana}, 'aprende-a-ver-tu-ser', 'm2')`;

// --- Bea: nueva, primera consulta mañana, por confirmar otra ---
const bea = await pac('Beatriz Nueva', 'bea@resend.dev', '098 333 444', { cons: null });
await res({ nombre: 'Beatriz Nueva', email: 'bea@resend.dev', tel: '098333444', pac: bea, fecha: d(1), hora: '11:00', creada: d(-2) });
await res({ nombre: 'Carla Espera', email: 'carla@resend.dev', tel: '097555666', fecha: d(3), hora: '12:00', estado: 'a_confirmar', pagado: false, sena: null, forma: 'transferencia', creada: d(0) });
// --- Hoy en el consultorio ---
const dani = await pac('Daniela Hoy', 'dani@resend.dev', '096 777 888');
await res({ nombre: 'Daniela Hoy', email: 'dani@resend.dev', tel: '096777888', pac: dani, fecha: d(0), hora: '15:00', creada: d(-5) });
// --- Eva: alumna (solo curso) ---
const eva = await pac('Eva Alumna', 'eva@resend.dev', '095 999 000', { cons: null, origen: 'formacion' });
await sql`insert into inscripciones_cursos (curso_id, curso_nombre, nombre, email, monto_esperado, estado, token_acceso, pagado_at, paciente_id, mp_monto)
  values ('pack-completo', 'Pack completo', 'Eva Alumna', 'eva@resend.dev', 3500, 'pagada', ${crypto.randomBytes(24).toString('base64url')}, now() - interval '3 days', ${eva}, 3500)`;
// --- Historia de meses anteriores (para métricas) ---
for (let i = 0; i < 14; i++) {
  await res({ nombre: 'Paciente ' + (i % 6), tel: '09400000' + (i % 6), fecha: d(-14 - i * 8), hora: i % 2 ? '16:00' : '13:00', atendida: true, total: i % 3 ? 1800 : 3200, sena: i % 3 ? 1800 : 3200, forma: i % 2 ? 'transferencia' : 'mercadopago', sede: i % 4 ? mvd.id : sj.id });
}
await sql`insert into newsletter_suscriptores (email, estado, confirmado_at) values ('uno@resend.dev','confirmado',now()),('dos@resend.dev','confirmado',now()) on conflict do nothing`;
console.log('Datos de ejemplo cargados. Entrá a /mi-cuenta con ana@resend.dev.');
