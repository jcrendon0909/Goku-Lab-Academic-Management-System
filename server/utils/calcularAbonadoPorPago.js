/**
 * Calcula cuánto efectivo cubre cada cargo mensual según el libro de abonos.
 * Los movimientos nuevos usan aplicaciones explícitas; los históricos conservan
 * la regla legacy de asignar el importe completo a su pagoId.
 */
export function calcularAbonadoPorPago(abonos = []) {
  const abonadoPorPago = new Map();

  const sumar = (pagoId, importe) => {
    const id = String(pagoId || "").trim();
    const monto = Number(importe);
    if (!id || !Number.isFinite(monto) || monto <= 0) return;
    abonadoPorPago.set(id, (abonadoPorPago.get(id) || 0) + monto);
  };

  for (const abono of abonos) {
    if (!abono || abono.activo === false) continue;

    if (abono.esquemaAplicacion === "periodos") {
      for (const aplicacion of abono.aplicaciones || []) {
        sumar(aplicacion?.pagoId, aplicacion?.montoAplicado);
      }
      continue;
    }

    // Compatibilidad con el historial previo al esquema de aplicaciones.
    sumar(abono.pagoId, abono.montoAbono);
  }

  return abonadoPorPago;
}
