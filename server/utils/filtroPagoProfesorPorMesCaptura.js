/**
 * El gasto de nómina se reconoce en el mes en que el movimiento se captura.
 * La fecha editable del pago puede referirse al periodo trabajado y diferir
 * del momento en que el desembolso quedó registrado en el sistema.
 */
export function filtroPagoProfesorPorMesCaptura(inicio, fin) {
  return {
    createdAt: { $gte: inicio, $lt: fin },
    activo: { $ne: false },
  };
}
