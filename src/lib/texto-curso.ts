/**
 * Texto de un módulo (lo que escribe Ceci en /admin → Cursos) → HTML seguro.
 *
 * Formato simple, pensado para pegar desde Word o escribir a mano:
 *  - párrafos separados por una línea en blanco (un salto simple = misma línea);
 *  - "## Subtítulo" (y "### " para uno más chico);
 *  - "- " o "• " → lista; "1. " → lista numerada;
 *  - "> " → recuadro de nota;
 *  - **negrita**, *cursiva*, [texto](https://link).
 * Todo se escapa antes: nunca pasa HTML de lo que se escribe.
 */

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** Formato dentro de una línea (sobre texto ya escapado). */
function enLinea(s: string): string {
  return esc(s)
    .replace(/\[([^\]]{1,200})\]\((https?:\/\/[^\s)]{1,500})\)/g, (_, t, u) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>');
}

export function textoAHtml(texto: string | null | undefined): string {
  const lineas = String(texto ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let parrafo: string[] = [];
  let lista: { tipo: 'ul' | 'ol'; items: string[] } | null = null;
  let nota: string[] = [];

  const cerrarParrafo = () => {
    if (parrafo.length) out.push(`<p>${enLinea(parrafo.join(' '))}</p>`);
    parrafo = [];
  };
  const cerrarLista = () => {
    if (lista) out.push(`<${lista.tipo}>${lista.items.map((i) => `<li>${enLinea(i)}</li>`).join('')}</${lista.tipo}>`);
    lista = null;
  };
  const cerrarNota = () => {
    if (nota.length) out.push(`<aside class="lec__nota"><p>${enLinea(nota.join(' '))}</p></aside>`);
    nota = [];
  };
  const cerrarTodo = () => {
    cerrarParrafo();
    cerrarLista();
    cerrarNota();
  };

  for (const cruda of lineas) {
    const l = cruda.trim();
    if (!l) {
      cerrarTodo();
      continue;
    }
    let m: RegExpMatchArray | null;
    if ((m = l.match(/^(#{2,3})\s+(.+)$/))) {
      cerrarTodo();
      out.push(m[1].length === 2 ? `<h3>${enLinea(m[2])}</h3>` : `<h4>${enLinea(m[2])}</h4>`);
    } else if ((m = l.match(/^>\s?(.*)$/))) {
      cerrarParrafo();
      cerrarLista();
      nota.push(m[1]);
    } else if ((m = l.match(/^(?:[-•*])\s+(.+)$/))) {
      cerrarParrafo();
      cerrarNota();
      if (lista?.tipo !== 'ul') {
        cerrarLista();
        lista = { tipo: 'ul', items: [] };
      }
      lista.items.push(m[1]);
    } else if ((m = l.match(/^\d{1,2}[.)]\s+(.+)$/))) {
      cerrarParrafo();
      cerrarNota();
      if (lista?.tipo !== 'ol') {
        cerrarLista();
        lista = { tipo: 'ol', items: [] };
      }
      lista.items.push(m[1]);
    } else if (lista && /^\s{2,}/.test(cruda)) {
      // Continuación de un ítem (línea con sangría).
      lista.items[lista.items.length - 1] += ' ' + l;
    } else {
      cerrarLista();
      cerrarNota();
      parrafo.push(l);
    }
  }
  cerrarTodo();
  return out.join('\n');
}
