import { getCollection, type CollectionEntry } from 'astro:content';
import { GALERIA, fotoValida, type FotoId } from '../data/galeria-newsletter';

export type Entrada = CollectionEntry<'blog'>;
export type Tipo = Entrada['data']['tipo'];

/** Etiqueta visible de cada tipo de entrada (singular y plural para los filtros). */
export const TIPOS: Record<Tipo, { label: string; plural: string }> = {
  novedad: { label: 'Novedad', plural: 'Novedades' },
  tip: { label: 'Tip', plural: 'Tips' },
  nota: { label: 'Nota', plural: 'Notas' },
};

/** Hoy en Uruguay (UTC-3), como YYYY-MM-DD. */
export const hoyUY = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
export const fechaIso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Entrada programada: está marcada como publicada pero su fecha todavía no
 * llegó. No sale en la web hasta ese día; esa mañana el cron
 * /api/cron/publicar-programadas vuelve a publicar el sitio y aparece sola.
 */
export const estaProgramada = (data: { publicado: boolean; fecha: Date }) =>
  data.publicado && fechaIso(data.fecha) > hoyUY();
/** Ya está (o tiene que estar) en la web: publicada y con la fecha cumplida. */
export const yaSalio = (data: { publicado: boolean; fecha: Date }) =>
  data.publicado && fechaIso(data.fecha) <= hoyUY();

const esPreview = () => process.env.VERCEL_ENV === 'preview';

/**
 * Entradas visibles, de la más reciente a la más vieja. Los borradores
 * (`publicado: false`) solo aparecen en `npm run dev`, para poder revisarlos
 * antes de publicarlos; nunca llegan al build de producción ni al sitemap.
 * Las programadas (fecha futura) tampoco llegan a producción hasta su día; en
 * los previews de Vercel sí se ven, para poder revisarlas antes.
 */
export async function getEntradas(): Promise<Entrada[]> {
  const entradas = await getCollection(
    'blog',
    ({ data }) => yaSalio(data) || (esPreview() && data.publicado) || import.meta.env.DEV
  );
  return entradas.sort((a, b) => b.data.fecha.getTime() - a.data.fecha.getTime());
}

export const fmtFecha = (d: Date) =>
  d.toLocaleDateString('es-UY', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * Foto de portada de una entrada (id de la galería): la que eligió Ceci, o si
 * no eligió, una de la galería que depende del slug (siempre la misma para esa
 * entrada, y entradas distintas no quedan todas con la misma foto).
 */
export function fotoDeEntrada(e: Entrada): FotoId {
  if (fotoValida(e.data.imagen)) return e.data.imagen;
  // Solo entre las fotos del espacio: las de una edición puntual (verano-…) se
  // eligen a mano, y sumarlas acá le cambiaría la portada a las entradas viejas.
  const fijas = GALERIA.filter((f) => !f.id.startsWith('verano-'));
  let h = 0;
  for (const c of e.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return fijas[h % fijas.length].id;
}

/** Minutos de lectura aproximados (200 palabras por minuto). */
export const minutosDeLectura = (cuerpo: string | undefined) =>
  Math.max(1, Math.round((cuerpo || '').split(/\s+/).filter(Boolean).length / 200));
