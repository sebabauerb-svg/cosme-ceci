/**
 * Fotos fijas para el mail del newsletter: Ceci elige una para la cabecera
 * (siempre lleva una) y, si quiere, una para cada novedad. Los archivos los
 * genera scripts/galeria-newsletter.py en public/email/galeria/ en dos tamaños:
 * <id>-ancha.jpg (cabecera, 1200x520) y <id>.jpg (novedad, 480x360).
 *
 * Para sumar fotos: ver el comentario del script. Si algún día hace falta subir
 * fotos desde el panel, la opción pensada es Vercel Blob.
 */
export const GALERIA = [
  { id: 'portada', etiqueta: 'Portada del sitio' },
  { id: 'espacio-1', etiqueta: 'El espacio (1)' },
  { id: 'espacio-2', etiqueta: 'El espacio (2)' },
  { id: 'espacio-3', etiqueta: 'El espacio (3)' },
  // Ediciones de verano 2026-27 (imágenes que pasó Ceci con cada nota).
  { id: 'verano-1', etiqueta: 'Verano 1 · Rutina de verano' },
  { id: 'verano-2', etiqueta: 'Verano 2 · Protector en la playa' },
  { id: 'verano-3', etiqueta: 'Verano 3 · Calma y crema' },
  { id: 'verano-4', etiqueta: 'Verano 4 · Textura del protector' },
  { id: 'verano-5', etiqueta: 'Verano 5 · Fórmulas' },
  { id: 'verano-6', etiqueta: 'Verano 6 · Aire libre' },
  { id: 'verano-7', etiqueta: 'Verano 7 · Cremas y texturas' },
  { id: 'verano-8', etiqueta: 'Verano 8 · Alimentación' },
] as const;

export type FotoId = (typeof GALERIA)[number]['id'];
export const CABECERA_POR_DEFECTO: FotoId = 'portada';

export const fotoValida = (v: unknown): v is FotoId => GALERIA.some((f) => f.id === v);

/** Rutas relativas al sitio (se completan con la base pública al armar el mail). */
export const rutaCabecera = (id: FotoId) => `/email/galeria/${id}-ancha.jpg`;
export const rutaFoto = (id: FotoId) => `/email/galeria/${id}.jpg`;
export const RUTA_LOGO = '/email/logo-cg.png';
export const RUTA_FIRMA = '/email/ceci-firma.jpg';
