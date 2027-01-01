import { parseFechaCalendario } from "./fechasCalendario.js";

/**
 * Filtro MongoDB para inscripciones vigentes en una fecha civil.
 * Respeta inicio y fin de vigencia y conserva compatibilidad con registros
 * históricos que no tengan fechaInscripcion.
 */
export function filtroInscripcionVigenteEnFecha(fecha) {
  const fechaDia = parseFechaCalendario(fecha);
  if (!fechaDia) throw new Error("Fecha de consulta de inscripción inválida.");

  return {
    $and: [
      {
        $or: [
          { estatus: { $in: ["Activa", "activa", "ACTIVA", "active"] } },
          {
            estatus: { $in: ["Finalizada", "finalizada", "FINALIZADA"] },
            fechaFin: { $gte: fechaDia },
          },
        ],
      },
      {
        $or: [
          { fechaInscripcion: { $exists: false } },
          { fechaInscripcion: null },
          { fechaInscripcion: { $lte: fechaDia } },
        ],
      },
    ],
  };
}
