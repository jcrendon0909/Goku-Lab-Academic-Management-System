/**
 * Detecta inscripciones con créditos históricos que aún no están distribuidos
 * entre mensualidades. En esos casos, la sincronización debe conservar los
 * cargos futuros para conciliación manual en lugar de cancelarlos.
 */
export function obtenerInscripcionesConCreditoNoDistribuido({ abonos = [], pagos = [] } = {}) {
  const claveInscripcion = (registro) =>
    String(registro?.idAlumno || "").trim() + "|" + String(registro?.grupoId || "").trim();
  const pagosPorId = new Map(
    pagos.filter((pago) => pago?.pagoId).map((pago) => [String(pago.pagoId), pago])
  );
  const importesLegadosPorPago = new Map();
  const inscripcionesProtegidas = new Set();

  for (const abono of abonos) {
    if (!abono || abono.activo === false) continue;
    const clave = claveInscripcion(abono);
    if (clave !== "|" && Number(abono.saldoNoAplicado) > 0) {
      inscripcionesProtegidas.add(clave);
    }
    if (abono.esquemaAplicacion === "periodos") continue;
    const pagoId = String(abono.pagoId || "").trim();
    const monto = Number(abono.montoAbono);
    if (!pagoId || !Number.isFinite(monto) || monto <= 0) continue;
    importesLegadosPorPago.set(pagoId, (importesLegadosPorPago.get(pagoId) || 0) + monto);
  }

  for (const pago of pagos) {
    const clave = claveInscripcion(pago);
    if (clave === "|") continue;
    if (Number(pago.saldoAFavor) > 0 || pago.tipoPago === "adelantado") {
      inscripcionesProtegidas.add(clave);
    }
  }

  for (const [pagoId, totalAbonado] of importesLegadosPorPago) {
    const pago = pagosPorId.get(pagoId);
    if (!pago) continue;
    const monto = Math.max(0, Number(pago.montoPago) || 0);
    const descuento = Math.min(100, Math.max(0, Number(pago.descuentoAplicado) || 0));
    const exigible = monto * (1 - descuento / 100);
    if (totalAbonado > exigible + 0.01) {
      inscripcionesProtegidas.add(claveInscripcion(pago));
    }
  }

  inscripcionesProtegidas.delete("|");
  return inscripcionesProtegidas;
}
