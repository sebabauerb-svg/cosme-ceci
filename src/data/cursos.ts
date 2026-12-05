/**
 * Formación: cursos que Ceci vende por la web (dic-2026, primera versión).
 *
 * Fuente: los documentos de Ceci en /Cursos (copy web, programa y materiales).
 * El guion y las diapositivas son material DOCENTE de Ceci: no se publican.
 * Lo que recibe la alumna al pagar es lo de `materiales` (cuaderno/manual como
 * página imprimible + videos cuando estén grabados).
 *
 * Definido por Ceci (30-nov-2026):
 *  - Precios FINALES en pesos (sin sumar el 10% de Mercado Pago aparte):
 *    Aprende a Ver tu Ser $1.800 · Automaquillaje Consciente $2.100 · Pack ambos $3.500.
 *  - Se venden por separado y además como Pack (ver PACKS).
 *  - Automaquillaje: online grabado (60 min + manual), compra automática.
 *  - Videos: YouTube "No listado", incrustados en la página de acceso. Cargar el
 *    link en `url` de cada clase; mientras sea null dice "Disponible muy pronto".
 *
 * Dic-2026 (pedido de Sebas): los precios se editan en /admin → Precios (grupo
 * "Formación", claves `curso:<id>`); el `precio` de acá es solo el valor inicial
 * y de respaldo. La alumna ve sus cursos en Mi cuenta → Mis cursos, agrupados por
 * `categoria`, con cada módulo (`clases`) por separado y su avance (progreso_cursos,
 * por `Clase.id`: NO cambiar los ids de una clase ya publicada o se pierde el avance).
 */
import type { Precios } from '../lib/precios-vigentes';

export type Clase = {
  /** Id estable del módulo: con él se guarda el avance de cada alumna. */
  id: string;
  titulo: string;
  minutos: number;
  descripcion: string;
  /** Link del video (no listado). null = todavía no está grabado/subido. */
  url: string | null;
};

export type Curso = {
  id: string;
  titulo: string;
  /** Tipo de curso: en Mi cuenta los cursos se agrupan por esto. */
  categoria: string;
  bajada: string;
  formato: string;
  duracion: string;
  /**
   * ¿Ya tiene sus clases en video? Mientras sea false, el curso se lee en la web
   * (dic-2026): no se muestran minutos ni se promete video. Al grabar, pasarlo a
   * true y actualizar formato, duración e "incluye".
   */
  videos: boolean;
  /** Precio final en pesos uruguayos (lo que se cobra por Mercado Pago). null = a definir. */
  precio: number | null;
  paraQuien: string[];
  programa: { titulo: string; minutos: number; descripcion: string }[];
  /** Lo que incluye. El PRIMER ítem es el acceso a los módulos (el pack lo junta en uno). */
  incluye: string[];
  /** Clases en video que se habilitan en la página de acceso. */
  clases: Clase[];
  /** Id del material descargable (ver MATERIALES). */
  material: keyof typeof MATERIALES;
};

export const CURSOS: Curso[] = [
  {
    id: 'aprende-a-ver-tu-ser',
    titulo: 'Aprende a Ver tu Ser',
    categoria: 'Cuidado de la piel',
    bajada:
      'Criterio clínico para el cuidado consciente de tu piel. Un entrenamiento breve para dejar de comprar por impulso, entender cómo funciona tu barrera cutánea y construir una rutina minimalista, efectiva y sin excesos.',
    formato: 'Curso online',
    duracion: '4 módulos para leer a tu ritmo',
    videos: false,
    precio: 1800,
    paraQuien: [
      'Si tenés un nécessaire lleno de frascos a medio usar y sentís que tu piel sigue reactiva, deshidratada o sin luz.',
      'Si querés independizarte de las tendencias de redes y aprender a leer tu piel con criterio.',
      'Si sos paciente y querés aprovechar mejor lo que invertís en dermocosmética, antes o durante tu acompañamiento en consultorio.',
    ],
    programa: [
      {
        titulo: 'La ilusión del exceso',
        minutos: 10,
        descripcion: 'Por qué acumular activos puede comprometer el manto ácido y la economía de tu piel.',
      },
      {
        titulo: 'Anatomía visual de tu piel',
        minutos: 10,
        descripcion:
          'Cómo leer hidratación, sebo, sensibilidad y pérdida de agua transepidérmica (TEWL) frente al espejo.',
      },
      {
        titulo: 'Auditoría del nécessaire',
        minutos: 10,
        descripcion:
          'Paso a paso para depurar tu baño, detectar incompatibilidades entre productos y calcular el costo real por uso.',
      },
      {
        titulo: 'El método de construcción minimalista',
        minutos: 10,
        descripcion: 'Una rutina esencial de mañana y noche, y cómo adaptarla a cada estación.',
      },
    ],
    incluye: [
      'Los 4 módulos en tu cuenta, para leer a tu ritmo, marcar tu avance y volver cuando quieras.',
      'Cuaderno de trabajo descargable: test de autoevaluación de tu piel, planilla de auditoría del nécessaire y matriz de rotación estacional.',
    ],
    clases: [
      { id: 'm1', titulo: 'Módulo 1 — La ilusión del exceso', minutos: 10, descripcion: 'Manto ácido, fatiga de barrera y cosmética basada en evidencia.', url: null },
      { id: 'm2', titulo: 'Módulo 2 — Anatomía visual de tu piel', minutos: 10, descripcion: 'Deshidratación vs. piel seca, sensibilidad y protocolo de auto-observación.', url: null },
      { id: 'm3', titulo: 'Módulo 3 — Auditoría del nécessaire', minutos: 10, descripcion: 'Mantener, pausar o descartar; incompatibilidades y lectura de etiquetas (INCI).', url: null },
      { id: 'm4', titulo: 'Módulo 4 — Construcción minimalista', minutos: 10, descripcion: 'Los 4 pilares, día vs. noche y la piel en cada estación.', url: null },
    ],
    material: 'cuaderno-ver-tu-ser',
  },
  {
    id: 'automaquillaje-consciente',
    titulo: 'Automaquillaje Consciente',
    categoria: 'Maquillaje',
    bajada:
      'Piel real y luz consciente. Aprendé a maquillarte desde el criterio de la cosmetología médica: preparar tu piel para que el maquillaje se funda de forma natural, revisar tu nécessaire para evitar compras innecesarias y resolver un maquillaje de unos 10 minutos sobre una piel bien preparada.',
    formato: 'Curso online',
    duracion: '4 módulos para leer a tu ritmo',
    videos: false,
    precio: 2100,
    paraQuien: [
      'Si sentís que la base se te cuartea, se oxida o te marca la textura.',
      'Si querés un maquillaje liviano que acompañe tu piel en vez de taparla.',
      'Si tenés muchos productos de color y querés quedarte solo con lo esencial.',
    ],
    programa: [
      {
        titulo: 'Preparación de la piel y compatibilidad de productos',
        minutos: 15,
        descripcion:
          'Cómo preparar la piel antes del color, la regla de compatibilidad entre bases al agua y siliconadas, y los tiempos del protector solar.',
      },
      {
        titulo: 'Piel real y corrección selectiva',
        minutos: 20,
        descripcion:
          'Identificar tu subtono, neutralizar ojeras y rojeces sin exceso de producto y aplicar bases livianas solo donde hace falta.',
      },
      {
        titulo: 'Luz, volumen y mirada descansada',
        minutos: 15,
        descripcion: 'Rubor, contorno suave e iluminación en crema; cejas y pestañas definidas y limpias.',
      },
      {
        titulo: 'Higiene de herramientas y nécessaire de color',
        minutos: 10,
        descripcion: 'Limpieza de brochas y esponjas, vencimientos reales (PAO) y un kit cápsula de 7 esenciales.',
      },
    ],
    incluye: [
      'Los 4 módulos en tu cuenta, paso a paso, para leer a tu ritmo y volver cuando quieras.',
      'Manual descargable: del cuidado al color, guía de subtonos, tu kit cápsula de 7 esenciales y calendario de vencimientos.',
    ],
    clases: [
      { id: 'c1', titulo: 'Clase 1 — Preparación de la piel', minutos: 15, descripcion: 'Compatibilidad entre productos y el protocolo antes del color.', url: null },
      { id: 'c2', titulo: 'Clase 2 — Piel real y corrección selectiva', minutos: 20, descripcion: 'Subtonos, neutralización y bases livianas solo donde hace falta.', url: null },
      { id: 'c3', titulo: 'Clase 3 — Luz, volumen y mirada', minutos: 15, descripcion: 'Rubor, contorno e iluminación en crema; cejas y pestañas.', url: null },
      { id: 'c4', titulo: 'Clase 4 — Higiene y nécessaire de color', minutos: 10, descripcion: 'Brochas, vencimientos (PAO) y el kit cápsula de 7 esenciales.', url: null },
    ],
    material: 'manual-automaquillaje',
  },
];

export const cursoPorId = (id: unknown): Curso | null =>
  typeof id === 'string' ? (CURSOS.find((c) => c.id === id) ?? null) : null;

/* ------------------------------------------------------------------ */
/* Packs: varios cursos juntos con precio con beneficio                 */
/* ------------------------------------------------------------------ */

export type Pack = { id: string; titulo: string; bajada: string; precio: number; cursos: string[] };

export const PACKS: Pack[] = [
  {
    id: 'pack-completo',
    titulo: 'Pack Formación completa',
    bajada:
      'Los dos cursos juntos: aprendé a leer tu piel y armar una rutina con criterio, y a maquillarte cuidando tu barrera cutánea.',
    precio: 3500,
    cursos: ['aprende-a-ver-tu-ser', 'automaquillaje-consciente'],
  },
];

export const packPorId = (id: unknown): Pack | null =>
  typeof id === 'string' ? (PACKS.find((p) => p.id === id) ?? null) : null;

export const cursosDePack = (p: Pack): Curso[] => p.cursos.map(cursoPorId).filter((c): c is Curso => !!c);

/** Clave de un curso o pack en la tabla `precios` (/admin → Precios). */
export const claveFormacion = (id: string) => `curso:${id}`;

/**
 * Precio vigente de un curso o pack: el que cargó Ceci en /admin → Precios
 * (null = "Sin precio", no se vende). Sin `p` (o sin fila), el del código.
 */
export function precioVigente(item: { id: string; precio: number | null }, p?: Precios | null): number | null {
  const v = p?.[claveFormacion(item.id)];
  return v ? v.precio : item.precio;
}

/** Lo que suman los cursos del pack comprados por separado (para mostrar el ahorro). */
export const precioSeparado = (pk: Pack, p?: Precios | null) =>
  cursosDePack(pk).reduce((t, c) => t + (precioVigente(c, p) ?? 0), 0);

/**
 * Lo que se puede comprar (un curso o un pack): id, nombre, precio vigente y los
 * cursos a los que da acceso. Lo usan el API de compra, el panel y Mi cuenta.
 */
export type Producto = { id: string; titulo: string; precio: number | null; cursos: Curso[] };

export function productoFormacion(id: unknown, p?: Precios | null): Producto | null {
  const c = cursoPorId(id);
  if (c) return { id: c.id, titulo: c.titulo, precio: precioVigente(c, p), cursos: [c] };
  const pk = packPorId(id);
  if (pk) return { id: pk.id, titulo: pk.titulo, precio: precioVigente(pk, p), cursos: cursosDePack(pk) };
  return null;
}

/** ¿Se puede comprar online? Necesita precio (pasale el precio vigente). */
export const aLaVenta = (p: { precio: number | null }) => (p.precio ?? 0) > 0;

/** Id del video de YouTube a partir del link (watch, youtu.be, shorts, live o embed). */
export function idYoutube(url: string | null): string | null {
  if (!url) return null;
  const m = url.match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

/* ------------------------------------------------------------------ */
/* Materiales que recibe la alumna (página imprimible en /formacion/acceso) */
/* ------------------------------------------------------------------ */

export type Tabla = { titulo: string; intro?: string; columnas: string[]; filas: string[][] };
export type Seccion =
  | { tipo: 'tabla'; tabla: Tabla }
  | { tipo: 'pasos'; titulo: string; intro?: string; pasos: { titulo: string; texto: string }[] }
  | { tipo: 'texto'; titulo: string; texto: string };

export type Material = { titulo: string; subtitulo: string; secciones: Seccion[] };

const vacias = (n: number, cols: number, numerar = true) =>
  Array.from({ length: n }, (_, i) => [numerar ? `${i + 1}.` : '', ...Array(cols - 1).fill('')]);

export const MATERIALES = {
  'cuaderno-ver-tu-ser': {
    titulo: 'Cuaderno de trabajo: Aprende a Ver tu Ser',
    subtitulo: 'Material para alumnas · Cosmetología Médica de Autor',
    secciones: [
      {
        tipo: 'texto',
        titulo: 'Antes de empezar',
        texto:
          'Sumá un producto nuevo por vez y probalo primero unos días en una zona chica (detrás de la oreja o en la línea de la mandíbula). Si estás embarazada, buscando un embarazo o amamantando, consultá antes de usar retinoides (retinol, retinaldehído) o ácidos exfoliantes. Si tenés una condición de piel diagnosticada (acné inflamatorio, rosácea, dermatitis) o algo te arde, se agrieta o empeora, suspendé y consultá con un profesional.',
      },
      {
        tipo: 'tabla',
        tabla: {
          titulo: '1. Autoevaluación de tu piel (frente al espejo)',
          intro:
            'Hacé este registro a primera hora, con luz natural de ventana, 15 minutos después de lavar tu rostro suavemente y sin ningún producto aplicado.',
          columnas: ['Qué observar', 'En tu piel', 'Qué indica'],
          filas: [
            ['Sensación tras la limpieza', '☐ Confortable  ☐ Tirantez leve  ☐ Ardor o picazón', 'Tirantez o ardor indican alteración del manto ácido o un limpiador demasiado detergente.'],
            ['Distribución del sebo', '☐ Mate uniforme  ☐ Brillo solo en zona T  ☐ Brillo generalizado', 'Define la textura adecuada (gel-crema, emulsión fluida o crema rica).'],
            ['Signos de deshidratación (TEWL)', '☐ Líneas finas al gesticular  ☐ Opacidad  ☐ Descamación fina', 'Falta de agua superficial: pide humectantes (glicerina, ácido hialurónico, pantenol).'],
            ['Reactividad vascular', '☐ Tono homogéneo  ☐ Rubor en mejillas o aletas nasales  ☐ Calor local', 'Puede indicar una piel reactiva: evitá exfoliantes físicos, alcohol y fragancias. Si la rojez es persistente, arde o aparecen granitos, consultá con un profesional.'],
          ],
        },
      },
      {
        tipo: 'tabla',
        tabla: {
          titulo: '2. Planilla de auditoría del nécessaire',
          intro:
            'Anotá cada producto que tenés hoy en tu baño y decidí qué hacer con él. Costo por uso: dividí lo que pagaste por la cantidad aproximada de aplicaciones que trae.',
          columnas: ['Producto y marca', 'Función / activo principal', 'Apertura / estado (PAO)', 'Costo por uso', 'Mantener / Pausar / Descartar'],
          filas: vacias(8, 5),
        },
      },
      {
        tipo: 'tabla',
        tabla: {
          titulo: '3. Combinaciones a no superponer',
          intro: 'Al auditar, fijate si estás usando juntas algunas de estas combinaciones.',
          columnas: ['Combinación', 'Por qué', 'Cómo resolverlo'],
          filas: [
            ['Retinoide + ácido exfoliante la misma noche', 'Aumenta la posibilidad de irritación y de alterar la barrera.', 'Alternalos en noches distintas.'],
            ['Dos exfoliantes juntos (dos ácidos, o un ácido y un exfoliante físico)', 'Puede llevar a sobreexfoliar la piel.', 'Quedate con uno solo y usalo con la frecuencia que tu piel tolere.'],
            ['Varios productos con el mismo activo (por ejemplo, tres con niacinamida)', 'No suma beneficio y puede sensibilizar.', 'Elegí el que mejor te funcione y dejá el resto.'],
            ['Vitamina C + ácido exfoliante al mismo tiempo, en piel sensible', 'Puede irritar.', 'Vitamina C de día y el ácido de noche, en noches alternas.'],
          ],
        },
      },
      {
        tipo: 'tabla',
        tabla: {
          titulo: '4. Arquitectura de tu rutina minimalista',
          columnas: ['Paso', 'Mañana (defensa y protección)', 'Noche (reparación y renovación)'],
          filas: [
            ['1. Higiene', 'Limpiador suave respetuoso del pH (o solo agua tibia si la piel es muy seca).', 'Doble limpieza si usaste maquillaje o protector resistente, o limpiador syndet.'],
            ['2. Preparación / activo', 'Antioxidante (vitamina C estable, niacinamida o ferúlico) / hidratante.', 'Activo renovador o reparador según tolerancia.'],
            ['3. Emulsión de barrera', 'Hidratante ligero según tu tipo de piel.', 'Crema reparadora con ceramidas, pantenol o escualano.'],
            ['4. Protección', 'Protector solar FPS 50+ de amplio espectro (innegociable).', 'No aplica.'],
          ],
        },
      },
      {
        tipo: 'tabla',
        tabla: {
          titulo: '5. Matriz de rotación estacional',
          columnas: ['Estación', 'Desafío del ambiente', 'Ajuste recomendado'],
          filas: [
            ['Otoño', 'Baja brusca de humedad y daño solar acumulado del verano.', 'Inicio progresivo de renovadores suaves y refuerzo de lípidos de barrera.'],
            ['Invierno', 'Viento frío, calefacción y más pérdida de agua (TEWL).', 'Texturas más emolientes y mayor foco en la renovación nocturna.'],
            ['Primavera', 'Más radiación UV, polen y reactividad.', 'Aligerar texturas, potenciar antioxidantes de día y calmar la reactividad.'],
            ['Verano', 'Máxima radiación UV, calor, sudor y oxidación.', 'Texturas fluidas, antioxidantes y fotoprotección estricta.'],
          ],
        },
      },
    ],
  },
  'manual-automaquillaje': {
    titulo: 'Manual de clase: Automaquillaje Consciente',
    subtitulo: 'Guía práctica de piel real y luz · Cosmetología Médica de Autor',
    secciones: [
      {
        tipo: 'texto',
        titulo: 'Antes de empezar',
        texto:
          'Probá cada producto nuevo primero en una zona chica. No te maquilles sobre heridas, lesiones abiertas o una infección (por ejemplo, conjuntivitis), y descartá la máscara y el delineador que hayas usado durante una infección. Si algo te arde, te pica o te irrita, retiralo y consultá con un profesional.',
      },
      {
        tipo: 'pasos',
        titulo: '1. Paso a paso: del cuidado al color',
        pasos: [
          { titulo: 'Preparación (minuto 0)', texto: 'Limpiá el rostro con un producto suave sin sulfatos. Aplicá tu sérum hidratante o emulsión reparadora sobre la piel apenas húmeda.' },
          { titulo: 'Protector solar y tiempo de asentamiento (minuto 3)', texto: 'Aplicá tu protector FPS 50+. Regla de oro: esperá 10 a 15 minutos antes de maquillarte, así forma una película pareja y no hace bolitas.' },
          { titulo: 'Corrección selectiva (minuto 15)', texto: 'Una mínima cantidad de corrector fluido solo en el ángulo interno de la ojera y alrededor de las aletas nasales. Difuminá con toques suaves, sin arrastrar.' },
          { titulo: 'Unificar la piel (minuto 17)', texto: 'Si querés más uniformidad, aplicá un tinte hidratante o base fluida desde el centro del rostro hacia afuera, dejando respirar sienes y pómulos.' },
          { titulo: 'Rubor y luz (minuto 19)', texto: 'Rubor en crema sobre la parte alta del pómulo, difuminando hacia la sien.' },
          { titulo: 'Sellado (minuto 21)', texto: 'Solo si tu zona T es oleosa: una cantidad mínima de polvo traslúcido fino en aletas nasales y mentón.' },
          { titulo: 'Mirada y labios (minuto 22)', texto: 'Peiná las cejas hacia arriba y aplicá máscara de pestañas desde la raíz. Si querés más definición, delineá entre las pestañas superiores (tightlining). Terminá con un bálsamo con color.' },
        ],
      },
      {
        tipo: 'tabla',
        tabla: {
          titulo: '2. Guía rápida de subtonos',
          columnas: ['Tu subtono', 'Cómo reconocerlo con luz natural', 'Bases y correctores que van'],
          filas: [
            ['Cálido / dorado', 'Al sol la piel toma un matiz dorado o durazno; las venas de la muñeca se ven verdosas.', 'Bases con matiz amarillo suave, dorado o miel. Corrector durazno para ojeras.'],
            ['Frío / rosado', 'La piel tiende al rubor rosado; las venas se ven azuladas o violáceas.', 'Bases porcelana, rosado neutro o beige frío. Corrector salmón claro.'],
            ['Neutro / oliva', 'Equilibrio entre cálido y frío, o un matiz verdoso sutil (un subtono frecuente en nuestra región).', 'Bases neutras o con subtono oliva (evitar las muy naranjas o rosadas).'],
          ],
        },
      },
      {
        tipo: 'tabla',
        tabla: {
          titulo: '3. Mi kit cápsula de 7 esenciales',
          intro: 'Completalo con los productos que mejor van con tu piel, sin duplicados.',
          columnas: ['Categoría', 'Producto elegido (marca / tono)', '¿Lo tengo o lo repongo?'],
          filas: [
            ['1. Corrector de ojeras / rojeces', '', ''],
            ['2. Tinte hidratante o base ligera', '', ''],
            ['3. Rubor en crema', '', ''],
            ['4. Polvo traslúcido fino (opcional)', '', ''],
            ['5. Gel o lápiz de cejas', '', ''],
            ['6. Máscara de pestañas', '', ''],
            ['7. Bálsamo o tinte labial', '', ''],
          ],
        },
      },
      {
        tipo: 'tabla',
        tabla: {
          titulo: '4. Calendario de higiene y vencimiento (PAO)',
          intro:
            'Son referencias: siempre manda el símbolo del envase abierto (PAO: 6M, 12M…) de cada producto. Descartalo antes si cambia el olor, la textura o el color.',
          columnas: ['Producto / herramienta', 'Vida útil abierto', 'Cuidado'],
          filas: [
            ['Máscara de pestañas y delineadores líquidos', '3 a 6 meses (antes si cambia el olor o se seca).', 'No bombear el cepillo dentro del tubo.'],
            ['Bases fluidas y correctores', '6 a 12 meses.', 'Preferir dosificador o espátula limpia; evitar meter los dedos.'],
            ['Productos en crema (rubores, labiales)', '12 a 18 meses.', 'Limpiar la superficie de vez en cuando con un tisú.'],
            ['Productos en polvo', '18 a 24 meses.', 'Mantenerlos cerrados y lejos del vapor de la ducha.'],
            ['Brochas y esponjas', 'Reutilizables (esponjas: cambiar cada 3 meses).', 'Lavar cada semana con jabón neutro y secar en horizontal.'],
          ],
        },
      },
      {
        tipo: 'texto',
        titulo: '5. Desmaquillado nocturno',
        texto:
          'Nunca te acuestes maquillada ni te desmaquilles frotando con toallitas. Disolvé maquillaje y protector con un bálsamo o aceite limpiador en un masaje suave de 30 segundos, emulsioná con agua tibia y terminá con tu limpiador facial suave de siempre.',
      },
    ],
  },
} satisfies Record<string, Material>;
