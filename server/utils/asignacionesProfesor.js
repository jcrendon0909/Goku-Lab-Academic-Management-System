/**
 * Registra un cambio de profesor sin sobrescribir la asignación histórica.
 * Las fechas son civiles normalizadas a medianoche UTC y fechaFin es exclusiva.
 */
export function obtenerAsignacionProfesorEnFecha(grupo, fecha) {
  const objetivo = new Date(fecha);
  if (Number.isNaN(objetivo.getTime())) return null;
  const historial = Array.isArray(grupo?.historialProfesores) ? grupo.historialProfesores : [];
  if (!historial.length) {
    const inicioBase = grupo?.fechaCreacion || grupo?.createdAt;
    if (inicioBase) {
      const inicioRaw = new Date(inicioBase);
      if (!Number.isNaN(inicioRaw.getTime())) {
        const inicioGrupo = new Date(Date.UTC(
          inicioRaw.getUTCFullYear(),
          inicioRaw.getUTCMonth(),
          inicioRaw.getUTCDate()
        ));
        if (objetivo < inicioGrupo) return null;
      }
    }
    return grupo?.idProfesor
      ? { idProfesor: String(grupo.idProfesor), nombreProfesor: String(grupo.nombreProfesor || "") }
      : null;
  }
  const asignacion = historial.find((item) => {
    const inicio = new Date(item.fechaInicio);
    const fin = item.fechaFin ? new Date(item.fechaFin) : null;
    return !Number.isNaN(inicio.getTime()) && inicio <= objetivo &&
      (!fin || objetivo < fin);
  });
  return asignacion
    ? { idProfesor: String(asignacion.idProfesor || ""), nombreProfesor: String(asignacion.nombreProfesor || "") }
    : null;
}

export function registrarCambioProfesorGrupo(
  grupo,
  { idProfesor, nombreProfesor, fechaEfectiva, fechaActual = new Date(), usuario = "admin" }
) {
  if (!grupo || !fechaEfectiva || Number.isNaN(new Date(fechaEfectiva).getTime())) {
    throw new Error("Grupo o fecha efectiva inválidos.");
  }

  const nuevoId = String(idProfesor || "").trim();
  const nuevoNombre = String(nombreProfesor || "").trim();
  const actualId = String(grupo.idProfesor || "").trim();
  const actualNombre = String(grupo.nombreProfesor || "").trim();
  const fechaCambio = new Date(fechaEfectiva);

  if (nuevoId === actualId) {
    grupo.nombreProfesor = nuevoNombre;
    return { changed: false, fechaEfectiva: fechaCambio };
  }

  const historial = Array.isArray(grupo.historialProfesores)
    ? grupo.historialProfesores
    : [];

  let abierta = null;
  for (let i = historial.length - 1; i >= 0; i--) {
    if (!historial[i].fechaFin) {
      abierta = historial[i];
      break;
    }
  }

  if (abierta) {
    if (String(abierta.idProfesor || "").trim() !== actualId) {
      throw new Error("El historial de profesores no coincide con la asignación actual. Requiere revisión.");
    }
    const inicio = new Date(abierta.fechaInicio);
    if (fechaCambio <= inicio) {
      throw new Error("La fecha efectiva debe ser posterior al inicio de la asignación vigente.");
    }
    abierta.fechaFin = fechaCambio;
  } else if (actualId) {
    const inicioBase = grupo.fechaCreacion || grupo.createdAt || fechaCambio;
    const inicioRaw = new Date(inicioBase);
    const inicio = Number.isNaN(inicioRaw.getTime())
      ? inicioRaw
      : new Date(Date.UTC(
          inicioRaw.getUTCFullYear(),
          inicioRaw.getUTCMonth(),
          inicioRaw.getUTCDate()
        ));
    if (Number.isNaN(inicio.getTime()) || fechaCambio < inicio) {
      throw new Error("La fecha efectiva no puede ser anterior al inicio conocido del grupo.");
    }
    historial.push({
      idProfesor: actualId,
      nombreProfesor: actualNombre,
      fechaInicio: inicio,
      fechaFin: fechaCambio,
      fechaInicioInferida: true,
      fechaRegistro: new Date(),
      registradoPor: usuario,
    });
  }

  if (nuevoId) {
    historial.push({
      idProfesor: nuevoId,
      nombreProfesor: nuevoNombre,
      fechaInicio: fechaCambio,
      fechaFin: null,
      fechaInicioInferida: false,
      fechaRegistro: new Date(),
      registradoPor: usuario,
    });
  }

  grupo.historialProfesores = historial;
  const asignacionActual = obtenerAsignacionProfesorEnFecha(grupo, fechaActual);
  grupo.idProfesor = asignacionActual?.idProfesor || "";
  grupo.nombreProfesor = asignacionActual?.nombreProfesor || "";

  return { changed: true, fechaEfectiva: fechaCambio, asignacionActual };
}
