import type { APIRoute } from 'astro';
import { getSql } from '../../../lib/db';
import { crearPreferencia, mpConfigurado, origenPublico } from '../../../lib/mercadopago';
import { leerPrecios } from '../../../lib/precios-vigentes';
import { productoFormacion, aLaVenta } from '../../../data/cursos';
import { ensureCursos, formacionActiva, nuevoToken, PREFIJO_REF } from '../../../lib/cursos';

export const prerender = false;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Freno simple al abuso (por instancia serverless).
const intentos = new Map<string, { n: number; hasta: number }>();
function rateOk(ip: string) {
  const ahora = Date.now();
  const c = intentos.get(ip);
  if (!c || c.hasta < ahora) {
    intentos.set(ip, { n: 1, hasta: ahora + 10 * 60 * 1000 });
    return true;
  }
  return ++c.n <= 6;
}

// POST /api/formacion/comprar  { curso, nombre, email, telefono?, regalo?: { nombre, email, mensaje? } } → { url } del checkout de Mercado Pago.
// El precio sale SIEMPRE del servidor (/admin → Precios, con respaldo en src/data/cursos.ts),
// nunca del navegador. Cuotas: las que permita la cuenta de Mercado Pago de Ceci (sin tope acá).
export const POST: APIRoute = async ({ request, clientAddress }) => {
  let ip = 'desconocida';
  try {
    ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || clientAddress || ip;
  } catch {
    /* sin ip en dev */
  }
  if (!rateOk(ip)) return json({ error: 'Demasiados intentos. Probá de nuevo en unos minutos.' }, 429);

  if (!formacionActiva()) return json({ error: 'Las inscripciones todavía no están abiertas.' }, 403);

  const body = (await request.json().catch(() => null)) as any;
  const curso = productoFormacion(body?.curso, await leerPrecios({ fresco: true }));
  if (!curso || !aLaVenta(curso)) return json({ error: 'Este curso no está a la venta todavía.' }, 400);

  const nombre = String(body?.nombre ?? '').trim().slice(0, 120);
  const email = String(body?.email ?? '').trim().toLowerCase().slice(0, 200);
  const telefono = String(body?.telefono ?? '').replace(/[^\d+ ]/g, '').trim().slice(0, 30) || null;
  if (nombre.length < 2) return json({ error: 'Escribí tu nombre.' }, 400);
  if (!EMAIL_RE.test(email)) return json({ error: 'Revisá tu email: ahí te llega el acceso al curso.' }, 400);

  // Regalo: quien paga no es quien hace el curso. La fila queda a nombre de quien
  // lo RECIBE (su email es el del acceso y el de su cuenta); quien paga queda en
  // regalo_de*. Si puso su propio email como destinataria, no es un regalo.
  let regalo: { nombre: string; email: string; mensaje: string | null } | null = null;
  if (body?.regalo && typeof body.regalo === 'object') {
    const rNombre = String(body.regalo.nombre ?? '').trim().slice(0, 120);
    const rEmail = String(body.regalo.email ?? '').trim().toLowerCase().slice(0, 200);
    const rMensaje = String(body.regalo.mensaje ?? '').trim().slice(0, 400) || null;
    if (rNombre.length < 2) return json({ error: 'Escribí el nombre de quien recibe el regalo.' }, 400);
    if (!EMAIL_RE.test(rEmail)) return json({ error: 'Revisá el email de quien recibe el regalo: ahí le llega el acceso.' }, 400);
    if (rEmail !== email) regalo = { nombre: rNombre, email: rEmail, mensaje: rMensaje };
  }

  if (!mpConfigurado()) return json({ error: 'El pago online no está disponible en este momento.' }, 503);

  const sql = getSql();
  await ensureCursos(sql);
  const precio = curso.precio as number;
  const ins = (await sql`
    insert into inscripciones_cursos
      (curso_id, curso_nombre, nombre, email, telefono, monto_esperado, moneda, token_acceso, regalo_de, regalo_de_email, regalo_mensaje, nota)
    values (${curso.id}, ${curso.titulo}, ${regalo ? regalo.nombre : nombre}, ${regalo ? regalo.email : email},
            ${regalo ? null : telefono}, ${precio}, 'UYU', ${nuevoToken()},
            ${regalo ? nombre : null}, ${regalo ? email : null}, ${regalo ? regalo.mensaje : null},
            ${regalo ? `Regalo de ${nombre} (${email}${telefono ? ` · ${telefono}` : ''})` : null})
    returning id
  `) as any[];
  const id = String(ins[0].id);

  try {
    const pref = await crearPreferencia({
      titulo: curso.cursos.length > 1 ? curso.titulo : `Curso: ${curso.titulo}`,
      precio,
      reservaId: id,
      referencia: `${PREFIJO_REF}${id}`,
      origin: origenPublico(request.url),
      email,
      volverA: `/formacion/${curso.id}`,
    });
    await sql`update inscripciones_cursos set mp_preference_id = ${pref.id} where id = ${id}`;
    return json({ url: pref.initPoint });
  } catch (e) {
    console.error('Formación: no se pudo crear la preferencia de MP:', e instanceof Error ? e.message : e);
    return json({ error: 'No pudimos abrir el pago. Probá de nuevo en un rato o escribinos por WhatsApp.' }, 502);
  }
};
