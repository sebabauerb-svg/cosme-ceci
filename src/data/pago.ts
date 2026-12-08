/**
 * DATOS DE COBRO
 * ==============
 * La web cobra una SEÑA para reservar el turno; el saldo se abona en la consulta.
 * Hay dos caminos: MercadoPago (confirma solo) o transferencia bancaria (Ceci
 * confirma a mano desde /admin cuando ve el pago).
 *
 * Los datos salen del mensaje que Ceci le manda hoy a cada paciente: la web
 * automatiza ese mismo mensaje, así que tienen que decir exactamente lo mismo.
 *
 * Si `transferencia.cuentaBrou` queda vacío, la web NO muestra el bloque bancario:
 * le dice a la paciente que Ceci le pasa los datos por WhatsApp. El resto del
 * flujo (reserva, hold del cupo, confirmación) funciona igual.
 *
 * El monto de la seña vive en `src/lib/precios.ts` (SENA_UYU): es la fuente de
 * verdad server-side y no debe duplicarse acá.
 */

export const transferencia = {
  /** Banco donde está la cuenta. */
  banco: 'BROU',
  /** Titular de la cuenta, como figura en el banco. */
  titular: 'Maria Gutierrez',
  /**
   * Es la MISMA cuenta escrita de dos formas: desde el propio BROU se usa con
   * guión, desde otro banco va todo junto. Mostramos las dos para que nadie
   * tenga que preguntar (y para que nadie transfiera a un número mal copiado).
   */
  cuentaBrou: '001217532-00004',
  cuentaOtrosBancos: '00121753200004',
  /** Tipo/moneda de la cuenta. Ej: 'Caja de ahorro en pesos'. Opcional. */
  tipo: '',
  /** Cédula del titular, si el banco la pide para transferir. Opcional. */
  ci: '',
};

/**
 * Cuenta en DÓLARES del mismo titular (dato de Sebas, 4-dic-2026). Se muestra
 * solo para transferir compras con precio en dólares (Club Premium); todo lo
 * demás se transfiere a la cuenta en pesos de arriba. Mismo formato: con guión
 * desde el BROU, todo junto desde otros bancos.
 */
export const transferenciaUsd = {
  cuentaBrou: '001217532-00003',
  cuentaOtrosBancos: '00121753200003',
};

/**
 * Concepto que Ceci le pide poner a la transferencia para poder identificarla.
 * La web lo completa con el nombre de quien reserva: "Seña Ana Pérez".
 */
export const CONCEPTO_PREFIJO = 'Seña';

/**
 * Política de cancelación (del mensaje de Ceci). Es una condición del pago, así
 * que se muestra ANTES de pagar, no recién en la confirmación.
 */
export const POLITICA_CANCELACION =
  'Para garantizar una atención organizada y puntual, te recordamos que los cambios o ' +
  'cancelaciones deben realizarse con al menos 24 horas de anticipación en Montevideo y en las ' +
  'consultas online, y con 48 horas en San José. De lo contrario, ' +
  'o en caso de inasistencia, el turno no será reembolsable. Si cancelás con esa anticipación, ' +
  'la seña queda a favor para tu próximo turno.';

/**
 * Horas de anticipación para cambiar o cancelar un turno, por sede (pedido de
 * Sebas, nov-2026: San José necesita más aviso). La clave es el nombre de la
 * sede como está en la base. Online y cualquier otra sede: 24 h. Si cambia,
 * actualizar también POLITICA_CANCELACION.
 */
export const ANTICIPACION_POR_SEDE: Record<string, number> = { 'San José': 48 };
export const ANTICIPACION_DEFAULT_H = 24;
export const anticipacionH = (sede?: string | null): number =>
  (sede && ANTICIPACION_POR_SEDE[sede]) || ANTICIPACION_DEFAULT_H;

/**
 * Formas de pago de tratamientos, paquetes y Club. Se muestran debajo de cada
 * precio. NO aplican a la seña online de las consultas, que es un monto fijo
 * (SENA_UYU).
 *
 * Regla de Sebas (nov-2026): el precio publicado es el de transferencia; con
 * Mercado Pago se suma un 10%, que cubre la comisión y la financiación de las
 * cuotas (Ceci absorbe ~7,5%; la paciente no paga interés aparte).
 * Solo se ofrece la POSIBILIDAD de pagar en cuotas: no hablar de interés ni de
 * "sin interés". Cuotas habilitadas en la cuenta de MP de Ceci (25-nov).
 * (Reemplaza al "10% de descuento por transferencia".)
 */
export const formasDePago = {
  /** Solo para precios en dólares (Club Premium): MP cobra en pesos (Sebas, 25-nov). */
  enPesosMp: 'Con Mercado Pago se cobra en pesos, al tipo de cambio de Mercado Pago',
  transferencia: 'Transferencia bancaria: el precio publicado',
  cuotas: 'Mercado Pago: precio publicado + 10%, con opción de pagar hasta en 6 cuotas',
};

/** ¿Hay datos bancarios cargados como para mostrarlos en la web? */
export function hayDatosTransferencia(): boolean {
  return Boolean(transferencia.banco && transferencia.cuentaBrou);
}

/**
 * Filas a mostrar (solo las cargadas), listas para render. Con moneda 'USD'
 * muestra la cuenta en dólares (si está cargada; si no, la de siempre).
 */
export function filasTransferencia(moneda: string = 'UYU'): Array<{ label: string; valor: string }> {
  const usd = moneda === 'USD' && !!transferenciaUsd.cuentaBrou;
  return [
    { label: 'Banco', valor: transferencia.banco },
    { label: 'Titular', valor: transferencia.titular },
    { label: 'Cuenta (desde BROU)', valor: usd ? transferenciaUsd.cuentaBrou : transferencia.cuentaBrou },
    { label: 'Desde otros bancos', valor: usd ? transferenciaUsd.cuentaOtrosBancos : transferencia.cuentaOtrosBancos },
    { label: 'Moneda', valor: usd ? 'Dólares (U$S)' : '' },
    { label: 'Tipo', valor: usd ? '' : transferencia.tipo },
    { label: 'Cédula', valor: transferencia.ci },
  ].filter((f) => f.valor);
}
