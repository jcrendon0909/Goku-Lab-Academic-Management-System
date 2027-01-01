/**
 * Calcula el importe neto exigible, efectivo recibido y saldo de un cargo.
 * montoOriginal conserva la mensualidad antes de descuentos; monto es el
 * importe exigible después del descuento aplicado.
 */
export function calcularResumenCargo({
  montoPago,
  descuentoAplicado = 0,
  totalAbonado = 0,
  estatus = "Pendiente",
  tipoPago = "normal",
}) {
  const montoOriginal = Number.isFinite(Number(montoPago)) ? Math.max(0, Number(montoPago)) : 0;
  const descuento = Number.isFinite(Number(descuentoAplicado))
    ? Math.min(100, Math.max(0, Number(descuentoAplicado)))
    : 0;
  const abonado = Number.isFinite(Number(totalAbonado)) ? Math.max(0, Number(totalAbonado)) : 0;
  const monto = montoOriginal * (1 - descuento / 100);

  let status;
  if (estatus === "Pagado" || tipoPago === "adelantado" || abonado >= monto) {
    status = "Pagado";
  } else if (abonado > 0) {
    status = "Parcial";
  } else {
    status = "Pendiente";
  }

  // Si el pago histórico no tiene documentos de abono, el estado Pagado
  // representa el importe neto cobrado. Si hay abonos, reportar el efectivo real.
  const pagado = abonado > 0 ? abonado : (status === "Pagado" ? monto : 0);
  const saldo = status === "Pagado" ? 0 : Math.max(0, monto - abonado);

  return {
    montoOriginal,
    descuentoAplicado: descuento,
    monto,
    pagado,
    saldo,
    status,
  };
}
