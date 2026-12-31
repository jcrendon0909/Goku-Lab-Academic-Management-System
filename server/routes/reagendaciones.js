import express from "express";
import { requireRole } from "../middleware/auth.js";
import Reagendacion from "../models/Reagendacion.js";
import Grupo from "../models/Grupo.js";
import Inscripcion from "../models/Inscripcion.js";
import Asistencia from "../models/Asistencia.js";
import {
  parseFechaHoraMexico, parseFechaCalendario, fechaCalendarioMexico,
  diaSemanaMexico, horaMexico, rangoDiaMexico, rangoDiaCalendario,
  formatearFechaHoraMexico,
} from "../utils/fechasCalendario.js";

const router = express.Router();

// Datos financieros y operaciones administrativas: acceso exclusivo de administradores.
router.use(requireRole("admin"));

// ============================================================
// UTILIDAD: Generar ID de reagendación
// ============================================================
const generarId = async (prefijo) => {
  const count = await Reagendacion.countDocuments();
  const num = String(count + 1).padStart(3, "0");
  return `${prefijo}${num}`;
};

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
    const gruposProfesor = await Grupo.find({
      idProfesor,
      Estatus: "Activo",
      diaClase: diaSemanaCapitalized,
    }).lean();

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
router.post("/", async (req, res) => {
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

    // Obtener grupo origen
    const grupoOrigen = await Grupo.findOne({ IdGrupo: idGrupoOrigen }).lean();
    if (!grupoOrigen) {
      return res.status(404).json({ error: `Grupo origen no encontrado: ${idGrupoOrigen}` });
    }

    // Obtener grupo destino (si es diferente)
    let grupoNuevo = null;
    if (idGrupoNuevo && idGrupoNuevo !== idGrupoOrigen) {
      grupoNuevo = await Grupo.findOne({ IdGrupo: idGrupoNuevo }).lean();
    }

    // Preparar datos de profesores
    const idProfesorOriginal = grupoOrigen.idProfesor || "";
    const profesorOriginalNombre = grupoOrigen.nombreProfesor || "Sin profesor";

    let idProfesorNuevo = grupoNuevo?.idProfesor || idProfesorOriginal;
    let profesorNuevoNombre = grupoNuevo?.nombreProfesor || profesorOriginalNombre;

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
    const reagendacionId = await generarId("REA");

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
    });

    // La asistencia guarda solo el día civil, no la hora del evento.
    const fechaNuevaDia = parseFechaCalendario(fechaCalendarioMexico(fechaNuevaObj));
    const rangoNuevaDia = rangoDiaCalendario(fechaNuevaDia);
    let asistenciaOriginal = null;
    let fechaOriginalDia = null;

    if (fechaOriginalObj) {
      fechaOriginalDia = parseFechaCalendario(fechaCalendarioMexico(fechaOriginalObj));
      const rangoOriginalDia = rangoDiaCalendario(fechaOriginalDia);
      asistenciaOriginal = await Asistencia.findOne({
        idAlumno,
        idGrupo: idGrupoOrigen,
        fecha: { $gte: rangoOriginalDia.inicio, $lt: rangoOriginalDia.fin },
        tipoRegistro: "regular",
      });

      nuevaReagendacion.asistenciaOriginalExistia = Boolean(asistenciaOriginal);
      if (asistenciaOriginal) {
        nuevaReagendacion.estadoOriginalAsistencia = asistenciaOriginal.estado;
        nuevaReagendacion.comentarioOriginalAsistencia = asistenciaOriginal.comentario || "";
        nuevaReagendacion.horaInicioOriginal = asistenciaOriginal.horaInicio || "";
        nuevaReagendacion.horaFinOriginal = asistenciaOriginal.horaFin || "";
        nuevaReagendacion.registradoPorOriginal = asistenciaOriginal.registradoPor || "";
      }
    }

    await nuevaReagendacion.save();
    console.log("✅ Reagendación guardada en MongoDB");

    if (fechaOriginalObj && fechaOriginalDia) {
      const comentarioOriginal = "Reagendado a " + formatearFechaHoraMexico(fechaNuevaObj);
      if (asistenciaOriginal) {
        asistenciaOriginal.estado = "justificado";
        asistenciaOriginal.comentario = comentarioOriginal;
        asistenciaOriginal.idReagendacion = reagendacionId;
        await asistenciaOriginal.save();
      } else {
        await Asistencia.create({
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
      }
    }

    await Asistencia.create({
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
    console.log("✅ Asistencia de reagendación creada con fecha calendario UTC");

    res.status(201).json(nuevaReagendacion);
  } catch (error) {
    console.error("❌ Error en POST /reagendaciones:", error);
    res.status(500).json({ error: error.message, stack: error.stack });
  }
});

// ============================================================
// PUT /:id - Actualizar modalidad (ya existe)
// ============================================================
router.put("/:id", async (req, res) => {
  // ... (código existente sin cambios) ...
});

// ============================================================
// DELETE /:id - Eliminar reagendación (ya existe)
// ============================================================
router.delete("/:id", async (req, res) => {
  // ... (código existente sin cambios) ...
});

// ============================================================
// DELETE /alumno/:idAlumno/:idGrupoNuevo - Quitar reagendación de un alumno
// ============================================================
router.delete("/alumno/:idAlumno/:idGrupoNuevo", async (req, res) => {
  // ... (código existente sin cambios) ...
});

export default router;