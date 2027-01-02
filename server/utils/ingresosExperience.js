/**
 * Helpers para conservar ingresos históricos de Experiences cuando una inscripción
 * fue marcada para usar libro de pagos, pero no tiene ningún movimiento asociado.
 * Si existe al menos un movimiento, el libro de pagos es la única fuente para evitar
 * duplicar el importe histórico.
 */
export function resolverTotalPagadoExperience(inscripcion, pagosPorInscripcion) {
  const key = String(inscripcion?._id ?? "");
  if (pagosPorInscripcion?.has(key)) {
    return Number(pagosPorInscripcion.get(key)) || 0;
  }
  const importeHistorico = inscripcion?.montoPagoHistoricoSnapshot ?? inscripcion?.montoPago;
  return Number(importeHistorico) || 0;
}

export function construirMovimientosIngresosExperience({
  pagos = [],
  inscripciones = [],
  idsConMovimientos = [],
} = {}) {
  const ids = new Set(idsConMovimientos.map((id) => String(id)));
  const movimientos = pagos
    .filter((pago) => pago?.activo !== false)
    .map((pago) => ({
      _id: pago._id,
      inscripcionId: pago.inscripcionId,
      idCursoVerano: pago.idCursoVerano,
      idAlumno: pago.idAlumno,
      nombreAlumno: pago.nombreAlumno,
      montoPago: Number(pago.montoPago) || 0,
      fechaPago: pago.fechaPago,
      tipoMovimiento: "pago",
    }));

  for (const inscripcion of inscripciones) {
    const id = String(inscripcion?._id ?? "");
    if (!id || ids.has(id)) continue;

    const fechaPago =
      inscripcion.fechaPagoHistoricoSnapshot ||
      inscripcion.fechaPago ||
      inscripcion.createdAt;
    if (!fechaPago) continue;

    movimientos.push({
      _id: inscripcion._id,
      inscripcionId: inscripcion._id,
      idCursoVerano: inscripcion.idCursoVerano,
      idAlumno: inscripcion.idAlumno,
      nombreAlumno: inscripcion.nombreAlumno,
      montoPago: resolverTotalPagadoExperience(inscripcion, new Map()),
      fechaPago,
      tipoMovimiento: "legacy",
    });
  }

  return movimientos;
}

/**
 * Una inscripción con importe histórico y sin movimientos requiere confirmación
 * antes de sustituir el cobro legacy por el nuevo libro de pagos.
 */
export function requiereConfirmacionReemplazoHistorico(inscripcion, cantidadMovimientos) {
  if (Number(cantidadMovimientos) > 0) return false;
  return Boolean(
    inscripcion?.usaHistorialPagos === true ||
    Number(inscripcion?.montoPagoHistoricoSnapshot ?? inscripcion?.montoPago ?? 0) > 0 ||
    inscripcion?.fechaPagoHistoricoSnapshot ||
    inscripcion?.fechaPago
  );
}
