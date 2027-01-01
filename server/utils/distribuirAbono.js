/**
 * Distribuye un único cobro, en orden cronológico, entre cargos mensuales.
 * El cobro conserva su fecha e importe total; cada aplicación solo representa
 * cuánto de ese movimiento cubre un periodo. Los importes se manejan en centavos.
 */
const aCentavos = (valor) => Math.round((Number(valor) + Number.EPSILON) * 100);

export function distribuirAbonoEntrePeriodos({ montoAbono, periodos = [] }) {
  const totalCentavos = aCentavos(montoAbono);
  if (!Number.isFinite(totalCentavos) || totalCentavos < 0) {
    throw new Error("El monto del abono debe ser un número válido no negativo.");
  }

  const ordenados = [...periodos].sort((a, b) => {
    const fechaA = new Date(a.fechaInicioPago).getTime();
    const fechaB = new Date(b.fechaInicioPago).getTime();
    return fechaA - fechaB || String(a.pagoId).localeCompare(String(b.pagoId));
  });

  let restante = totalCentavos;
  const aplicaciones = [];

  for (const periodo of ordenados) {
    if (restante <= 0) break;
    if (!periodo?.pagoId) continue;

    const pendiente = aCentavos(periodo.montoPendiente);
    if (!Number.isFinite(pendiente) || pendiente <= 0) continue;

    const aplicado = Math.min(restante, pendiente);
    aplicaciones.push({
      pagoId: String(periodo.pagoId),
      montoAplicado: aplicado / 100,
    });
    restante -= aplicado;
  }

  return {
    aplicaciones,
    montoAplicado: (totalCentavos - restante) / 100,
    saldoNoAplicado: restante / 100,
  };
}
