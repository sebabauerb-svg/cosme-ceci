/**
 * Opciones de "Mi registro" (lo que completa la paciente en su perfil).
 * Ceci puede pedir sacar, cambiar o agregar opciones: se editan acá.
 * Objetivos y hábitos son los mismos de la ficha (src/data/ficha.ts), así Ceci
 * compara lo que marca la paciente con lo que carga ella en la anamnesis.
 *
 * Es lo que la paciente siente y usa, con sus palabras: no es un diagnóstico.
 */
export { OBJETIVOS, HABITOS } from './ficha';

/** Cómo siente la piel hoy (puede marcar varias). */
export const SENSACIONES = [
  'Tirante',
  'Seca',
  'Grasa o brillosa',
  'Sensible o me arde',
  'Con brotes',
  'Con manchas',
  'Opaca',
  'La siento bien',
] as const;

/** Nota general de 1 a 5, con palabras para que no sea un número frío. */
export const NOTAS = { 1: 'Muy mal', 2: 'Mal', 3: 'Más o menos', 4: 'Bien', 5: 'Muy bien' } as const;

export const MOMENTOS = ['Mañana', 'Noche', 'Mañana y noche', 'Algunas veces por semana'] as const;

export const PASOS = ['Limpieza', 'Tónico', 'Sérum', 'Contorno de ojos', 'Hidratante', 'Protector solar', 'Exfoliante', 'Máscara', 'Otro'] as const;

/** Tope de productos por registro (alcanza para cualquier rutina real). */
export const MAX_PRODUCTOS = 20;

// ---------- Portal: check-in "¿Cómo venís?" y mensajes (dic-2026) ----------
// BORRADOR: las listas y los textos de abajo los tiene que confirmar Ceci
// antes de prender PORTAL_MENSAJES_ACTIVO. Son con las palabras de la
// paciente: no es un diagnóstico.

/** Qué notó desde la última sesión (puede marcar varias). */
export const REACCIONES = [
  'Nada fuera de lo esperado',
  'Enrojecimiento',
  'Ardor o picazón',
  'Descamación',
  'Brotes',
  'Otra cosa',
] as const;
/** La opción que significa "sin reacciones" (no cuenta como alerta para Ceci). */
export const SIN_REACCION = REACCIONES[0];

/** ¿Pudo seguir las indicaciones para casa? (una). */
export const ADHERENCIA = ['Sí, todas', 'Casi todas', 'Algunas', 'No pude'] as const;

/**
 * Se muestra cuando marca una reacción, y siempre junto a los mensajes.
 * BORRADOR: texto a confirmar con Ceci.
 */
export const AVISO_REACCION =
  'Si tenés hinchazón, dolor fuerte, ampollas o la reacción empeora, no esperes la respuesta por acá: escribile a Ceci por WhatsApp o consultá a tu médico.';

/** Plazo de respuesta que ve la paciente. BORRADOR: Ceci no definió un plazo. */
export const PLAZO_RESPUESTA = 'Ceci te responde apenas pueda.';

/** Topes para que nadie llene la base. */
export const MAX_FOTOS_ENVIO = 3;
export const MAX_MENSAJES_DIA = 10;
export const MAX_CHECKINS_DIA = 5;
export const MAX_FOTOS_DIA = 15;
/** Hasta cuántos días después de una sesión se le propone el check-in. */
export const DIAS_CHECKIN = 21;
