import type { APIRoute } from 'astro';
import { getSql, ensurePrecios } from '../../../lib/db';
import { isAdmin } from '../../../lib/admin';
import { clavesValidas, esModoReserva, invalidarPrecios, itemsVigentes, type ModoReserva } from '../../../lib/precios-vigentes';
import { modosVigentes } from '../../../lib/compras';

export const prerender = false;

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

const MAX = 1_000_000;
/** Entero en pesos o null ("valor en consulta" / sin paquete). Undefined = inválido. */
function monto(v: unknown): number | null | undefined {
  if (v === null || v === '') return null;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > MAX) return undefined;
  return v;
}

/** Catálogo vigente + cómo se reserva hoy cada tratamiento (para el panel). */
async function respuesta(extra: Record<string, unknown> = {}) {
  const items = await itemsVigentes();
  return json({ ok: true, ...extra, items, modos: modosVigentes(items) });
}

// GET /api/admin/precios → catálogo con los valores vigentes.
export const GET: APIRoute = async ({ cookies }) => {
  if (!isAdmin(cookies)) return json({ ok: false, error: 'No autorizado' }, 401);
  return respuesta();
};

type Fila = {
  clave: string;
  precio: number | null;
  paquete6: number | null;
  /** Solo tratamientos: seña, paquete de 12 y modo de reserva. */
  trat?: { sena: number | null; paquete12: number | null; modo: ModoReserva | null };
};

// POST /api/admin/precios
// body: { precios: [{ clave, precio: int|null, paquete6: int|null,
//                     sena?: int|null, paquete12?: int|null, modo?: 'sena'|'total'|'sesion'|null }] }
// Los tratamientos ('trat:') mandan además seña, paquete de 12 y modo; el resto no.
// Guarda (upsert) los ítems enviados. precio null = "Valor en consulta".
//  - sena vacía o 0 = la seña general.
//  - paquete12 vacío = sin paquete de 12 (se guarda 0: NULL queda para "lo del código").
//  - modo null = automático.
export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isAdmin(cookies)) return json({ ok: false, error: 'No autorizado' }, 401);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'Cuerpo inválido' }, 400);
  }
  const lista: any[] = Array.isArray(body?.precios) ? body.precios : [];
  if (!lista.length) return json({ ok: false, error: 'No hay precios para guardar.' }, 400);

  const validas = clavesValidas();
  const filas: Fila[] = [];
  for (const it of lista) {
    const precio = monto(it?.precio);
    const paquete6 = monto(it?.paquete6);
    const esTrat = typeof it?.clave === 'string' && it.clave.startsWith('trat:');
    const sena = esTrat ? monto(it?.sena ?? null) : null;
    const paquete12 = esTrat ? monto(it?.paquete12 ?? null) : null;
    const modoRaw = esTrat ? (it?.modo ?? null) : null;
    const modoOk = modoRaw === null || esModoReserva(modoRaw);
    const extrasFuera = !esTrat && it && typeof it === 'object' && ('sena' in it || 'paquete12' in it || 'modo' in it);
    if (
      typeof it?.clave !== 'string' || !validas.has(it.clave) || precio === undefined || paquete6 === undefined ||
      sena === undefined || paquete12 === undefined || !modoOk || extrasFuera
    ) {
      return json({ ok: false, error: `Valor inválido en ${it?.clave ?? 'un ítem'}.` }, 400);
    }
    filas.push({
      clave: it.clave,
      precio,
      paquete6: precio == null ? null : paquete6,
      ...(esTrat
        ? { trat: { sena: sena || null, paquete12: paquete12 ?? 0, modo: (modoRaw as ModoReserva | null) } }
        : {}),
    });
  }

  try {
    const sql = getSql();
    await ensurePrecios(sql);
    await sql.transaction(
      filas.map((f) =>
        f.trat
          ? sql`
              insert into precios (clave, precio, paquete6, sena, paquete12, modo, updated_at)
              values (${f.clave}, ${f.precio}, ${f.paquete6}, ${f.trat.sena}, ${f.trat.paquete12}, ${f.trat.modo}, now())
              on conflict (clave) do update
                set precio = excluded.precio, paquete6 = excluded.paquete6, sena = excluded.sena,
                    paquete12 = excluded.paquete12, modo = excluded.modo, updated_at = now()
            `
          : sql`
              insert into precios (clave, precio, paquete6, updated_at)
              values (${f.clave}, ${f.precio}, ${f.paquete6}, now())
              on conflict (clave) do update
                set precio = excluded.precio, paquete6 = excluded.paquete6, updated_at = now()
            `
      )
    );
    invalidarPrecios();
    return respuesta({ guardados: filas.length });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('POST /api/admin/precios:', msg);
    return json({ ok: false, error: 'No se pudieron guardar los precios. Probá de nuevo.' }, 500);
  }
};
