/**
 * TESTIMONIOS REALES (dic-2026)
 * =============================
 * Hasta ahora la home mostraba testimonios de ejemplo (ver el aviso en
 * src/components/Testimonios.astro y PENDIENTES-EQUIPO.md §3.1). Este es el
 * camino para reemplazarlos por reales y con permiso:
 *
 *  1. La paciente, desde Mi cuenta → "Contá tu experiencia", escribe su texto,
 *     elige cómo firmar y AUTORIZA expresamente la publicación.
 *  2. Queda 'pendiente'. No se publica nada solo.
 *  3. Ceci lo lee en /admin → Contenido → Testimonios y lo aprueba o no.
 *     No puede editar el texto: son las palabras de la paciente. Si promete
 *     curas o resultados, no se aprueba (ver skincare-legal-guardrails).
 *  4. Con MIN_PUBLICADOS aprobados, la home deja los de ejemplo y muestra los
 *     reales. La paciente puede retirar el suyo cuando quiera.
 */

export const MAX_TEXTO = 420;
export const MIN_TEXTO = 40;
/** Con menos aprobados que esto, la home sigue como estaba (no mezcla reales y de ejemplo). */
export const MIN_PUBLICADOS = 3;
/** Uno destacado + tres de apoyo: más alarga la sección sin sumar. Se muestran los últimos aprobados. */
export const MAX_EN_HOME = 4;
export const CIUDADES = ['Montevideo', 'San José', 'Otra ciudad'] as const;

export type Testimonio = {
  id: string;
  texto: string;
  firma: string;
  ciudad: string | null;
  estado: 'pendiente' | 'aprobado' | 'rechazado' | 'retirado';
  created_at: string;
};

export async function ensureTestimonios(sql: any) {
  await sql`
    create table if not exists testimonios (
      id uuid primary key default gen_random_uuid(),
      paciente_id uuid references pacientes(id) on delete cascade,
      texto text not null,
      firma text not null,
      ciudad text,
      estado text not null default 'pendiente' check (estado in ('pendiente','aprobado','rechazado','retirado')),
      consentimiento_at timestamptz not null default now(),
      revisado_at timestamptz,
      created_at timestamptz not null default now()
    )
  `;
  await sql`create index if not exists testimonios_estado on testimonios (estado, created_at desc)`;
  await sql`create index if not exists testimonios_paciente on testimonios (paciente_id)`;
  await sql`alter table testimonios enable row level security`;
}

/** "Ana Laura Pérez" → "Ana P." (lo que se propone como firma). */
export function firmaSugerida(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '';
  const pila = partes[0].charAt(0).toUpperCase() + partes[0].slice(1).toLowerCase();
  const apellido = partes.length > 1 ? partes[partes.length - 1] : '';
  return apellido ? `${pila} ${apellido.charAt(0).toUpperCase()}.` : pila;
}

const limpio = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';

export function testimonioValido(b: any): { ok: true; texto: string; firma: string; ciudad: string | null } | { ok: false; error: string } {
  const texto = limpio(b?.texto, MAX_TEXTO);
  const firma = limpio(b?.firma, 40);
  const ciudad = (CIUDADES as readonly string[]).includes(b?.ciudad) ? (b.ciudad as string) : null;
  if (texto.length < MIN_TEXTO) return { ok: false, error: 'Contá un poco más: con dos o tres líneas alcanza.' };
  if (firma.length < 2) return { ok: false, error: 'Decinos cómo querés firmar (por ejemplo, tu nombre y la inicial de tu apellido).' };
  if (b?.autorizo !== true) return { ok: false, error: 'Para publicarlo necesitamos tu autorización: marcá la casilla.' };
  return { ok: true, texto, firma, ciudad };
}

/** El testimonio vigente de la paciente (el último que no retiró), o null. */
export async function testimonioDe(sql: any, pacienteId: string): Promise<Testimonio | null> {
  const r = (await sql`
    select id, texto, firma, ciudad, estado, created_at from testimonios
     where paciente_id = ${pacienteId} and estado <> 'retirado'
     order by created_at desc limit 1
  `) as any[];
  return r[0] ?? null;
}

/**
 * Los aprobados para la home, o [] si todavía no alcanzan (la home entonces
 * queda como estaba). Nunca lanza: la home no se cae por esto.
 */
export async function testimoniosPublicados(sql: any): Promise<{ texto: string; autora: string; detalle: string }[]> {
  try {
    const r = (await sql`
      select texto, firma, ciudad from testimonios
       where estado = 'aprobado' order by revisado_at desc nulls last, created_at desc limit ${MAX_EN_HOME}
    `) as any[];
    if (r.length < MIN_PUBLICADOS) return [];
    return r.map((t) => ({ texto: t.texto, autora: t.firma, detalle: t.ciudad && t.ciudad !== 'Otra ciudad' ? t.ciudad : '' }));
  } catch {
    return [];
  }
}
