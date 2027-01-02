/**
 * El gasto de nómina se reconoce en el mes en que el movimiento se captura.
 * La fecha editable del pago puede referirse al periodo trabajado y diferir
 * del momento en que el desembolso quedó registrado en el sistema.
 */
import { rangoMesMexico } from "./fechasCalendario.js";

/**
 * Filtra pagos por el mes civil de captura en America/Mexico_City.
 * createdAt es un instante UTC; los límites deben respetar el huso local.
 */
export function filtroPagoProfesorPorMesCaptura(anio, mes) {
  const { inicio, fin } = rangoMesMexico(anio, mes);
  return {
    createdAt: { $gte: inicio, $lt: fin },
    activo: { $ne: false },
  };
}
