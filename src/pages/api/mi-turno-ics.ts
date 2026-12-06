import type { APIRoute } from 'astro';
import { getSql, ensureGestion } from '../../lib/db';
import { urlSitio } from '../../lib/reprogramar';
import { nombreConsulta } from '../../lib/cuenta';
import { sedeConDireccion } from '../../data/sedes';
import { site } from '../../data/site';

export const prerender = false;

/**
 * GET /api/mi-turno-ics?c=<código del turno> → el turno como archivo .ics, para
 * que la paciente lo guarde en el calendario de su teléfono ("Agregar a mi
 * calendario" en Mi cuenta y en /mi-turno).
 *
 * El código es el mismo secreto del link "cambiar mi horario" (token_gestion):
 * quien lo tiene ya puede ver y mover ese turno, así que acá no se expone nada
 * nuevo. Solo turnos confirmados con día y hora.
 */
const tokenOk = (t: unknown): t is string => typeof t === 'string' && /^[0-9a-f]{32}$/.test(t);
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\r?\n/g, '\\n');
const utc = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

export const GET: APIRoute = async ({ url }) => {
  const c = url.searchParams.get('c');
  if (!tokenOk(c)) return new Response('Link inválido', { status: 400 });
  try {
    const sql = getSql();
    await ensureGestion(sql);
    const rows = (await sql`
      select r.id, r.modalidad, r.tratamientos, r.notas, pl.tratamiento as plan_tratamiento,
             coalesce(s.nombre, '') as sede, r.fecha::text as fecha,
             to_char(r.hora,'HH24:MI') as hora, coalesce(r.duracion_min, 60) as duracion
        from reservas r left join sedes s on s.id = r.sede_id
        left join planes pl on pl.id = r.plan_id
       where r.token_gestion = ${c} and r.estado = 'confirmada' and r.fecha is not null and r.hora is not null
    `) as any[];
    const r = rows[0];
    if (!r) return new Response('No encontramos ese turno', { status: 404 });

    // Uruguay es UTC-3 todo el año (sin horario de verano).
    const inicio = new Date(`${r.fecha}T${r.hora}:00-03:00`);
    const fin = new Date(inicio.getTime() + Number(r.duracion) * 60000);
    // Mismo nombre que ve en Mi cuenta: una reserva cargada a mano es "Consulta", no "Reserva manual".
    const titulo = `${nombreConsulta(r)} con ${site.profesional.nombre}`;
    const lugar = r.sede ? sedeConDireccion(r.sede) ?? r.sede : 'Online (videollamada)';
    const link = `${urlSitio()}/mi-turno?c=${c}`;
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Cecilia Gutierrez Cosmetologia Medica//Turnos//ES',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:${r.id}@cgcosmetologiamedica.com`,
      `DTSTAMP:${utc(new Date())}`,
      `DTSTART:${utc(inicio)}`,
      `DTEND:${utc(fin)}`,
      `SUMMARY:${esc(titulo)}`,
      `LOCATION:${esc(lugar)}`,
      `DESCRIPTION:${esc(`Si necesitás cambiar el horario: ${link}`)}`,
      'BEGIN:VALARM',
      'TRIGGER:-P1D',
      'ACTION:DISPLAY',
      `DESCRIPTION:${esc(titulo)}`,
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    return new Response(ics, {
      headers: {
        'content-type': 'text/calendar; charset=utf-8',
        'content-disposition': 'attachment; filename="turno-cecilia-gutierrez.ics"',
        'cache-control': 'no-store',
      },
    });
  } catch (e) {
    console.error('GET /api/mi-turno-ics:', e instanceof Error ? e.message : e);
    return new Response('No pudimos armar el archivo.', { status: 500 });
  }
};
