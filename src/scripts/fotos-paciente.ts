/**
 * Fotos que manda la paciente desde Mi cuenta (check-in y mensajes).
 * Se achican y re-codifican a JPEG en el navegador: así entran en la base sin
 * ocupar de más, pasan el tope de 4,5 MB de Vercel y pierden el EXIF (la
 * ubicación GPS de la cámara del celular), porque el canvas no lo copia.
 * Se suben de a una, después de guardar el check-in o el mensaje.
 */

async function achicar(file: File, lado: number, calidad: number): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, mal) => {
      img.onload = ok;
      img.onerror = () => mal(new Error('No pudimos leer una de las fotos. Probá con otra.'));
      img.src = url;
    });
    const k = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', calidad).split(',')[1];
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Sube las fotos atadas a un registro o mensaje. Devuelve el primer error, o null. */
export async function subirFotos(files: File[], destino: { registro_id: string } | { mensaje_id: string }): Promise<string | null> {
  for (const file of files) {
    try {
      const [datos, mini] = await Promise.all([achicar(file, 1280, 0.8), achicar(file, 360, 0.7)]);
      const res = await fetch('/api/cuenta/portal', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ accion: 'foto', ...destino, datos, mini }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) return d.error || 'No pudimos subir una de las fotos.';
    } catch (e) {
      return (e as Error).message || 'No pudimos subir una de las fotos.';
    }
  }
  return null;
}

/**
 * Selector de fotos con vista previa y "quitar". `max` fotos como mucho.
 * Devuelve una función que da las elegidas.
 */
export function selectorFotos(input: HTMLInputElement, vista: HTMLElement, max: number): () => File[] {
  let elegidas: File[] = [];
  const pintar = () => {
    vista.replaceChildren(...elegidas.map((f, i) => {
      const d = document.createElement('div');
      d.className = 'pf-mini';
      const img = document.createElement('img');
      img.alt = `Foto ${i + 1}`;
      img.src = URL.createObjectURL(f);
      img.onload = () => URL.revokeObjectURL(img.src);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pf-quitar';
      b.setAttribute('aria-label', `Quitar la foto ${i + 1}`);
      b.textContent = '✕';
      b.addEventListener('click', () => { elegidas.splice(i, 1); pintar(); });
      d.append(img, b);
      return d;
    }));
    input.disabled = elegidas.length >= max;
  };
  input.addEventListener('change', () => {
    const nuevas = [...(input.files ?? [])].filter((f) => f.type.startsWith('image/'));
    elegidas = [...elegidas, ...nuevas].slice(0, max);
    input.value = '';
    pintar();
  });
  return () => elegidas;
}
