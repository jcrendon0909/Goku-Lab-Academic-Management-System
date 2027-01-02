import { parseFechaCalendario, fechaHoyCalendarioMexico } from "./fechasCalendario.js";

/**
 * Indica si una inscripción debe impedir la desactivación de un grupo por
 * seguir vigente en el calendario. Las inscripciones históricas se conservan;
 * solo las activas o finalizadas cuya fecha fin aún no llega cuentan.
 */
export function inscripcionCuentaParaCalendario(
  inscripcion,
  fechaReferencia = fechaHoyCalendarioMexico()
) {
  const estatus = String(inscripcion?.estatus ?? "Activa").trim().toLowerCase();
  if (estatus === "baja" || estatus === "inactiva") return false;

  const hoy = parseFechaCalendario(fechaReferencia);
  if (!hoy) return false;

  if (estatus === "finalizada") {
    const fechaFin = parseFechaCalendario(inscripcion?.fechaFin);
    return Boolean(fechaFin && fechaFin >= hoy);
  }

  if (estatus !== "activa" && estatus !== "active") return false;

  const fechaInicio = inscripcion?.fechaInscripcion
    ? parseFechaCalendario(inscripcion.fechaInscripcion)
    : null;
  return !fechaInicio || fechaInicio <= hoy;
}
