// Estados que representan una inscripción cerrada y cuyos cargos futuros
// pendientes deben cancelarse durante la sincronización.
export const ESTADOS_INSCRIPCION_CERRADA = Object.freeze([
  "Baja", "baja", "BAJA",
  "Finalizada", "finalizada", "FINALIZADA",
  "Inactiva", "inactiva", "INACTIVA",
]);
