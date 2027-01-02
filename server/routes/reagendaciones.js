import express from "express";
import mongoose from "mongoose";
import { createHash } from "node:crypto";
import { requireRole } from "../middleware/auth.js";
import Reagendacion from "../models/Reagendacion.js";
import Counter from "../models/Counter.js";
import { generarId } from "../utils/generarId.js";
import Grupo from "../models/Grupo.js";
import Inscripcion from "../models/Inscripcion.js";
import Asistencia from "../models/Asistencia.js";
import { obtenerAsignacionProfesorEnFecha } from "../utils/asignacionesProfesor.js";
import {
  parseFechaHoraMexico, parseFechaCalendario, fechaCalendarioMexico,
  diaSemanaMexico, horaMexico, rangoDiaMexico, rangoDiaCalendario,
  formatearFechaHoraMexico,
} from "../utils/fechasCalendario.js";

const router = express.Router();

function obtenerHuellaReagendacion(body = {}) {
  const fechaNueva = parseFechaHoraMexico(body.fechaHoraNueva);
  if (!fechaNueva) return null;
  const fechaOriginal = body.fechaHoraOriginal
    ? parseFechaHoraMexico(body.fechaHoraOriginal)
    : fechaNueva;
  if (body.fechaHoraOriginal && !fechaOriginal) return null;
  const datos = {
    idAlumno: String(body.idAlumno || "").trim(),
    idGrupoOrigen: String(body.idGrupoOrigen || "").trim(),
    idGrupoNuevo: String(body.idGrupoNuevo || body.idGrupoOrigen || "").trim(),
    nombreAlumno: String(body.nombreAlumno || "").trim(),
    fechaHoraOriginal: fechaOriginal.toISOString(),
    fechaHoraNueva: fechaNueva.toISOString(),
    comentario: String(body.comentario || ""),
    tipoReagendacion: String(body.tipoReagendacion || "temporal"),
    modalidad: String(body.modalidad || "Presencial"),
  };
  return {
    fechaNueva,
    fechaOriginal,
    fingerprint: createHash("sha256").update(JSON.stringify(datos)).digest("hex"),
  };
}

function puedeGestionarReagendacion(req, reagendacion) {
  if (String(req.user?.rol || "").toLowerCase() === "admin") return true;
  if (String(req.user?.rol || "").toLowerCase() !== "profesor") return false;
  const idProfesor = String(req.user?.idProfesor || "");
  return Boolean(idProfesor) && [
    reagendacion.idProfesorOriginal,
    reagendacion.idProfesorNuevo,
  ].map(String).includes(idProfesor);
}

async function cancelarReagendacion(reagendacion, req, session) {
  const documento = await Reagendacion.findById(reagendacion._id).session(session);
  if (!documento || documento.estatus !== "reagendado") {
    throw new Error("La reagendación ya está cancelada o no existe.");
  }

  const fechaCancelacion = new Date();
  const idReagendacion = documento.ReagendacionId;
  const motivo = String(req.body?.motivo || "Cancelada desde calendario").trim();

  documento.estatus = "cancelado";
  documento.fechaCancelacion = fechaCancelacion;
  documento.usuarioCancelacion = req.user?.usuario || "admin";
  documento.motivoCancelacion = motivo;
  await documento.save({ session });

  if (documento.fechaHoraOriginal) {
    const fechaOriginalDia = parseFechaCalendario(
      fechaCalendarioMexico(documento.fechaHoraOriginal)
    );
    const rangoOriginal = rangoDiaCalendario(fechaOriginalDia);
    const asistenciaOriginal = await Asistencia.findOne({
      idReagendacion,
      idAlumno: documento.idAlumno,
      idGrupo: documento.idGrupoOrigen,
      fecha: { $gte: rangoOriginal.inicio, $lt: rangoOriginal.fin },
    }).session(session);

    if (asistenciaOriginal) {
      if (documento.asistenciaOriginalExistia) {
        asistenciaOriginal.estado = documento.estadoOriginalAsistencia || "ausente";
        asistenciaOriginal.comentario = documento.comentarioOriginalAsistencia || "";
        asistenciaOriginal.horaInicio = documento.horaInicioOriginal || "";
        asistenciaOriginal.horaFin = documento.horaFinOriginal || "";
        asistenciaOriginal.registradoPor = documento.registradoPorOriginal || "";
        asistenciaOriginal.idReagendacion = "";
      } else {
        asistenciaOriginal.estado = "cancelado";
        asistenciaOriginal.comentario = motivo;
      }
      await asistenciaOriginal.save({ session });
    }
  }

  if (documento.fechaHoraNueva) {
    const fechaDestinoDia = parseFechaCalendario(
      fechaCalendarioMexico(documento.fechaHoraNueva)
    );
    const rangoDestino = rangoDiaCalendario(fechaDestinoDia);
    const idGrupoDestino = documento.idGrupoNuevo || documento.idGrupoOrigen;
    const comentarioDestino = documento.fechaHoraOriginal
      ? "Reagendado desde " + formatearFechaHoraMexico(documento.fechaHoraOriginal)
      : "Clase reagendada";
    const asistenciaDestino = await Asistencia.findOne({
      idAlumno: documento.idAlumno,
      idGrupo: idGrupoDestino,
      fecha: { $gte: rangoDestino.inicio, $lt: rangoDestino.fin },
      $or: [
        { idReagendacion },
        { comentario: comentarioDestino },
      ],
    }).session(session);

    if (asistenciaDestino) {
      asistenciaDestino.estado = "cancelado";
      asistenciaDestino.comentario = motivo;
      asistenciaDestino.idReagendacion = idReagendacion;
      await asistenciaDestino.save({ session });
    }
  }

  return {
    ReagendacionId: idReagendacion,
    fechaCancelacion,
    motivoCancelacion: motivo,
  };
}


// ============================================================
// UTILIDAD: Generar ID de reagendación
// ============================================================
async function generarIdReagendacionSeguro() {
  const totalExistente = await Reagendacion.countDocuments();
  await Counter.findOneAndUpdate(
    { nombre: "reagendacion" },
    { $max: { secuencia: totalExistente } },
    { upsert: true }
  );
  return generarId("reagendacion");
}

// ============================================================
// UTILIDAD: Verificar conflictos de horario
// ============================================================
async function verificarConflictosHorario({
  idProfesor,
  idAlumno,
  fechaHoraNueva,
  duracionClase = "2 horas",
  idGrupoOrigen,
}) {
  const conflictos = { profesor: false, alumno: false, mensaje: "" };
  const fecha = parseFechaHoraMexico(fechaHoraNueva);
  if (!fecha) throw new Error("Fecha de reagendación inválida");
  const diaSemana = diaSemanaMexico(fecha);
  const diaSemanaCapitalized = diaSemana.charAt(0).toUpperCase() + diaSemana.slice(1);
  const horaNueva = horaMexico(fecha);
  const rangoDia = rangoDiaMexico(fecha);

  // 1. Verificar conflicto del profesor
  if (idProfesor) {
    // Obtener grupos del profesor en ese día
    const gruposProfesorCandidatos = await Grupo.find({
      Estatus: "Activo",
      diaClase: diaSemanaCapitalized,
    }).lean();
    const gruposProfesor = gruposProfesorCandidatos.filter((grupo) =>
      obtenerAsignacionProfesorEnFecha(grupo, parseFechaCalendario(fechaCalendarioMexico(fecha)))?.idProfesor === String(idProfesor)
    );

    // Verificar si alguno coincide en horario
    for (const grupo of gruposProfesor) {
      if (grupo.horaClase === horaNueva) {
        conflictos.profesor = true;
        conflictos.mensaje = `El profesor ya tiene una clase en ese horario (${grupo.nombreCurso} - ${grupo.diaClase} ${grupo.horaClase}).`;
        break;
      }
    }

    // También verificar reagendaciones activas del profesor para esa fecha/hora
    if (!conflictos.profesor) {
      const reagendacionesProfesor = await Reagendacion.find({
        idProfesorNuevo: idProfesor,
        estatus: "reagendado",
        fechaHoraNueva: { $gte: rangoDia.inicio, $lt: rangoDia.fin }
      }).lean();
      for (const reag of reagendacionesProfesor) {
        const fechaReag = new Date(reag.fechaHoraNueva);
        if (horaMexico(fechaReag) === horaNueva) {
          conflictos.profesor = true;
          conflictos.mensaje = `El profesor ya tiene una clase reagendada en ese horario.`;
          break;
        }
      }
    }
  }

  // 2. Verificar conflicto del alumno
  if (idAlumno) {
    // Obtener inscripciones activas del alumno (excluyendo el grupo origen)
    const inscripciones = await Inscripcion.find({
      idAlumno,
      estatus: "Activa",
      grupoId: { $ne: idGrupoOrigen },
    }).lean();

    const gruposIds = inscripciones.map(ins => ins.grupoId);
    const gruposAlumno = await Grupo.find({
      IdGrupo: { $in: gruposIds },
      Estatus: "Activo",
      diaClase: diaSemanaCapitalized,
    }).lean();

    for (const grupo of gruposAlumno) {
      if (grupo.horaClase === horaNueva) {
        conflictos.alumno = true;
        conflictos.mensaje = `El alumno ya tiene otra clase en ese horario (${grupo.nombreCurso}).`;
        break;
      }
    }

    // También verificar reagendaciones del alumno para esa fecha/hora
    if (!conflictos.alumno) {
      const reagendacionesAlumno = await Reagendacion.find({
        idAlumno,
        estatus: "reagendado",
        fechaHoraNueva: { $gte: rangoDia.inicio, $lt: rangoDia.fin }
      }).lean();
      for (const reag of reagendacionesAlumno) {
        const fechaReag = new Date(reag.fechaHoraNueva);
        if (horaMexico(fechaReag) === horaNueva) {
          conflictos.alumno = true;
          conflictos.mensaje = `El alumno ya tiene una clase reagendada en ese horario.`;
          break;
        }
      }
    }
  }

  return conflictos;
}

// ============================================================
// POST / - Crear una reagendación (con validaciones)
// ============================================================
router.post("/", requireRole("admin"), async (req, res) => {
  try {
    console.log("📥 POST /reagendaciones - Payload recibido:", req.body);

    const {
      idAlumno,
      idGrupoOrigen,
      idGrupoNuevo,
      fechaHoraOriginal,
      fechaHoraNueva,
      comentario,
      tipoReagendacion,
      modalidad,
    } = req.body;

    // Validaciones básicas
    if (!idAlumno || !idGrupoOrigen || !fechaHoraNueva) {
      console.error("❌ Faltan campos obligatorios");
      return res.status(400).json({ error: "Faltan campos obligatorios" });
    }

    const idempotencyKey = String(req.get("Idempotency-Key") || req.body?.idempotencyKey || "").trim();
    if (idempotencyKey && !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
      return res.status(400).json({ error: "La clave Idempotency-Key no tiene un formato válido." });
    }
    const huella = obtenerHuellaReagendacion(req.body);
    if (!huella) return res.status(400).json({ error: "Fecha u hora de reagendación inválida" });
    const idempotencyScope = idempotencyKey
      ? `${String(req.user?.id || req.user?.usuario || "admin")}:POST:/reagendaciones`
      : "";
    if (idempotencyKey) {
      const existente = await Reagendacion.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (existente) {
        if (existente.requestFingerprint !== huella.fingerprint) {
          return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        }
        return res.status(200).json({ ...existente, replayed: true });
      }
    }
    const { fechaNuevaInstant, fechaOriginalInstant } = {
      fechaNuevaInstant: huella.fechaNueva,
      fechaOriginalInstant: huella.fechaOriginal,
    };

    // Obtener grupo origen
    const grupoOrigen = await Grupo.findOne({ IdGrupo: idGrupoOrigen }).lean();
    if (!grupoOrigen) {
      return res.status(404).json({ error: `Grupo origen no encontrado: ${idGrupoOrigen}` });
    }

    // Obtener grupo destino (si es diferente)
    let grupoNuevo = null;
    if (idGrupoNuevo && idGrupoNuevo !== idGrupoOrigen) {
      grupoNuevo = await Grupo.findOne({ IdGrupo: idGrupoNuevo }).lean();
      if (!grupoNuevo) {
        return res.status(404).json({ error: `Grupo destino no encontrado: ${idGrupoNuevo}` });
      }
      if (String(grupoNuevo.Estatus || "Activo").toLowerCase() !== "activo") {
        return res.status(409).json({ error: "No se puede reagendar a un grupo inactivo." });
      }
    }

    // Preparar datos de profesores
    const fechaNuevaAsignacion = parseFechaCalendario(fechaCalendarioMexico(fechaNuevaInstant));
    const fechaOriginalAsignacion = parseFechaCalendario(fechaCalendarioMexico(fechaOriginalInstant));
    const asignacionOriginal = obtenerAsignacionProfesorEnFecha(grupoOrigen, fechaOriginalAsignacion);
    const asignacionNueva = obtenerAsignacionProfesorEnFecha(grupoNuevo || grupoOrigen, fechaNuevaAsignacion);
    const idProfesorOriginal = asignacionOriginal?.idProfesor || "";
    const profesorOriginalNombre = asignacionOriginal?.nombreProfesor || "Sin profesor";

    const idProfesorNuevo = asignacionNueva?.idProfesor || idProfesorOriginal;
    const profesorNuevoNombre = asignacionNueva?.nombreProfesor || profesorOriginalNombre;

    // ✅ VALIDACIÓN DE CONFLICTOS DE HORARIO
    const duracion = grupoOrigen.duracionClase || "2 horas";
    const conflictos = await verificarConflictosHorario({
      idProfesor: idProfesorNuevo,
      idAlumno,
      fechaHoraNueva,
      duracionClase: duracion,
      idGrupoOrigen,
    });

    if (conflictos.profesor || conflictos.alumno) {
      return res.status(409).json({
        error: conflictos.mensaje,
        detalle: {
          profesor: conflictos.profesor,
          alumno: conflictos.alumno,
        },
      });
    }

    // Obtener nombre del alumno
    let nombreAlumno = req.body.nombreAlumno || "";
    if (!nombreAlumno) {
      const inscripcion = await Inscripcion.findOne({ idAlumno, grupoId: idGrupoOrigen }).lean();
      nombreAlumno = inscripcion?.nombreAlumno || idAlumno;
    }

    // Generar ID
    const reagendacionId = await generarIdReagendacionSeguro();

    // Las horas de clase se almacenan como instantes UTC, con semántica CDMX.
    const fechaNuevaObj = parseFechaHoraMexico(fechaHoraNueva);
    const fechaOriginalObj = fechaHoraOriginal ? parseFechaHoraMexico(fechaHoraOriginal) : null;
    if (!fechaNuevaObj || (fechaHoraOriginal && !fechaOriginalObj)) {
      return res.status(400).json({ error: "Fecha u hora de reagendación inválida" });
    }

    // Crear objeto de reagendación
    const nuevaReagendacion = new Reagendacion({
      ReagendacionId: reagendacionId,
      idAlumno,
      nombreAlumno,
      idGrupoOrigen,
      idGrupoNuevo: idGrupoNuevo || idGrupoOrigen,
      nombreCurso: grupoOrigen.nombreCurso || "Curso sin nombre",
      profesorOriginal: profesorOriginalNombre,
      profesorNuevo: profesorNuevoNombre,
      idProfesorOriginal: idProfesorOriginal,
      idProfesorNuevo: idProfesorNuevo,
      fechaHoraOriginal: fechaOriginalObj,
      fechaHoraNueva: fechaNuevaObj,
      tipoReagendacion: tipoReagendacion || "temporal",
      comentario: comentario || `Reagendado por ${nombreAlumno}`,
      duracion: duracion,
      modalidad: modalidad || "Presencial",
      motivo: "Reagendado desde sistema",
      estatus: "reagendado",
      ...(idempotencyKey ? { idempotencyScope, idempotencyKey, requestFingerprint: huella.fingerprint } : {}),
    });

    // La asistencia guarda solo el día civil, no la hora del evento.
    const fechaNuevaDia = parseFechaCalendario(fechaCalendarioMexico(fechaNuevaObj));
    const rangoNuevaDia = rangoDiaCalendario(fechaNuevaDia);

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        let asistenciaOriginal = null;
        let fechaOriginalDia = null;

        if (fechaOriginalObj) {
          fechaOriginalDia = parseFechaCalendario(fechaCalendarioMexico(fechaOriginalObj));
          const rangoOriginalDia = rangoDiaCalendario(fechaOriginalDia);
          asistenciaOriginal = await Asistencia.findOne({
            idAlumno,
            idGrupo: idGrupoOrigen,
            fecha: { $gte: rangoOriginalDia.inicio, $lt: rangoOriginalDia.fin },
            $or: [
              { tipoRegistro: "regular" },
              { tipoRegistro: { $exists: false } },
            ],
          }).session(session);

          nuevaReagendacion.asistenciaOriginalExistia = Boolean(asistenciaOriginal);
          if (asistenciaOriginal) {
            nuevaReagendacion.estadoOriginalAsistencia = asistenciaOriginal.estado;
            nuevaReagendacion.comentarioOriginalAsistencia = asistenciaOriginal.comentario || "";
            nuevaReagendacion.horaInicioOriginal = asistenciaOriginal.horaInicio || "";
            nuevaReagendacion.horaFinOriginal = asistenciaOriginal.horaFin || "";
            nuevaReagendacion.registradoPorOriginal = asistenciaOriginal.registradoPor || "";
          }
        }

        await nuevaReagendacion.save({ session });

        if (fechaOriginalObj && fechaOriginalDia) {
          const comentarioOriginal = "Reagendado a " + formatearFechaHoraMexico(fechaNuevaObj);
          if (asistenciaOriginal) {
            asistenciaOriginal.estado = "justificado";
            asistenciaOriginal.comentario = comentarioOriginal;
            asistenciaOriginal.idReagendacion = reagendacionId;
            await asistenciaOriginal.save({ session });
          } else {
            const nuevaAsistenciaOriginal = new Asistencia({
              idAlumno,
              idGrupo: idGrupoOrigen,
              idProfesor: idProfesorOriginal,
              fecha: fechaOriginalDia,
              estado: "justificado",
              comentario: comentarioOriginal,
              tipoRegistro: "regular",
              idReagendacion: reagendacionId,
              registradoPor: req.user?.usuario || "admin",
            });
            await nuevaAsistenciaOriginal.save({ session });
          }
        }

        const nuevaAsistenciaDestino = new Asistencia({
          idAlumno,
          idGrupo: idGrupoNuevo || idGrupoOrigen,
          idProfesor: idProfesorNuevo,
          fecha: fechaNuevaDia,
          estado: "pendiente",
          comentario: fechaOriginalObj
            ? "Reagendado desde " + formatearFechaHoraMexico(fechaOriginalObj)
            : "Clase reagendada",
          tipoRegistro: "reagendacion",
          idGrupoRegular: idGrupoOrigen,
          idReagendacion: reagendacionId,
          registradoPor: req.user?.usuario || "admin",
        });
        await nuevaAsistenciaDestino.save({ session });
      });
    } finally {
      await session.endSession();
    }
    res.status(201).json(nuevaReagendacion);
  } catch (error) {
    const key = String(req.get("Idempotency-Key") || req.body?.idempotencyKey || "").trim();
    if (error?.code === 11000 && key) {
      const scope = `${String(req.user?.id || req.user?.usuario || "admin")}:POST:/reagendaciones`;
      const existente = await Reagendacion.findOne({ idempotencyScope: scope, idempotencyKey: key }).lean();
      if (existente) {
        const huella = obtenerHuellaReagendacion(req.body);
        if (!huella || existente.requestFingerprint !== huella.fingerprint) {
          return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        }
        return res.status(200).json({ ...existente, replayed: true });
      }
    }
    console.error("❌ Error en POST /reagendaciones:", error);
    res.status(500).json({ error: error.message, stack: error.stack });
  }
});

// ============================================================
// PUT /:id - Actualizar modalidad (ya existe)
// ============================================================
router.put("/:id", requireRole("admin"), async (req, res) => {
  try {
    const reagendacion = await Reagendacion.findOne({
      ReagendacionId: req.params.id,
      estatus: "reagendado",
    });
    if (!reagendacion) return res.status(404).json({ error: "Reagendación activa no encontrada." });

    const { modalidad, comentario } = req.body || {};
    if (modalidad !== undefined) reagendacion.modalidad = String(modalidad).trim();
    if (comentario !== undefined) reagendacion.comentario = String(comentario).trim();
    await reagendacion.save();
    res.json({ ok: true, mensaje: "Reagendación actualizada.", reagendacion });
  } catch (error) {
    console.error("Error PUT /reagendaciones/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

// DELETE /:id - Cancelación auditada y reversible en asistencia.
router.delete("/:id", requireRole("admin", "profesor"), async (req, res) => {
  try {
    const id = req.params.id;
    let reagendacion = await Reagendacion.findOne({
      ReagendacionId: id,
      estatus: "reagendado",
    });
    if (!reagendacion && mongoose.Types.ObjectId.isValid(id)) {
      reagendacion = await Reagendacion.findOne({ _id: id, estatus: "reagendado" });
    }
    if (!reagendacion) {
      return res.status(404).json({ error: "Reagendación activa no encontrada." });
    }
    if (!puedeGestionarReagendacion(req, reagendacion)) {
      return res.status(403).json({ error: "Solo el profesor asignado o un administrador puede cancelar esta reagendación." });
    }

    const session = await mongoose.startSession();
    let resultado;
    try {
      await session.withTransaction(async () => {
        resultado = await cancelarReagendacion(reagendacion, req, session);
      });
    } finally {
      await session.endSession();
    }
    res.json({
      ok: true,
      mensaje: "Reagendación cancelada. Se conservaron sus datos y se actualizó la asistencia.",
      ...resultado,
    });
  } catch (error) {
    console.error("Error DELETE /reagendaciones/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

// DELETE /alumno/:idAlumno/:idGrupoNuevo - Quitar reagendaciones de un alumno.
router.delete("/alumno/:idAlumno/:idGrupoNuevo", requireRole("admin", "profesor"), async (req, res) => {
  try {
    const { idAlumno, idGrupoNuevo } = req.params;
    const reagendaciones = await Reagendacion.find({
      idAlumno,
      idGrupoNuevo,
      estatus: "reagendado",
    });
    if (!reagendaciones.length) {
      return res.status(404).json({ error: "No hay reagendaciones activas para este alumno y grupo." });
    }

    for (const reagendacion of reagendaciones) {
      if (!puedeGestionarReagendacion(req, reagendacion)) {
        return res.status(403).json({ error: "No tienes permisos para cancelar una o más de estas reagendaciones." });
      }
    }

    const session = await mongoose.startSession();
    const resultados = [];
    try {
      await session.withTransaction(async () => {
        resultados.length = 0;
        for (const reagendacion of reagendaciones) {
          resultados.push(await cancelarReagendacion(reagendacion, req, session));
        }
      });
    } finally {
      await session.endSession();
    }

    res.json({
      ok: true,
      mensaje: resultados.length + " reagendación(es) cancelada(s). Se conservó el historial.",
      resultados,
    });
  } catch (error) {
    console.error("Error DELETE /reagendaciones/alumno:", error);
    res.status(500).json({ error: error.message });
  }
});

export default router;