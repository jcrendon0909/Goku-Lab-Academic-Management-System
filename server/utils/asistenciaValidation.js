const ESTADOS_ASISTENCIA_VALIDOS = new Set([
  "presente", "ausente", "justificado", "retardo", "reagendado", "pendiente", "cancelado",
]);

/**
 * Valida la estructura de una lista de asistencia antes de consultar o escribir
 * documentos. La pertenencia del alumno al grupo se valida en la ruta con MongoDB.
 */
export function validarFormatoRegistrosAsistencia(registros) {
  if (!Array.isArray(registros)) return "La lista de alumnos no es válida.";
  const vistos = new Set();

  for (const registro of registros) {
    const idAlumno = String(registro?.idAlumno || "").trim();
    const tipoRegistro = registro?.tipoRegistro || "regular";
    const estado = registro?.estado || "ausente";
    if (!idAlumno) return "Todos los registros deben incluir un alumno válido.";
    if (!["regular", "reagendacion"].includes(tipoRegistro)) {
      return "Tipo de registro de asistencia inválido.";
    }
    if (!ESTADOS_ASISTENCIA_VALIDOS.has(estado)) return "Estado de asistencia inválido.";
    if (tipoRegistro === "reagendacion" && !String(registro.idReagendacion || "").trim()) {
      return "La asistencia reagendada debe incluir su identificador de reagendación.";
    }

    const llave = tipoRegistro + ":" + idAlumno;
    if (vistos.has(llave)) return "La lista contiene alumnos duplicados.";
    vistos.add(llave);
  }

  return null;
}
