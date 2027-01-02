import express from "express";
import { createHash } from "node:crypto";
import { requireRole } from "../middleware/auth.js";
import Grupo from "../models/Grupo.js";
import Alumno from "../models/Alumno.js";
import Inscripcion from "../models/Inscripcion.js";
import Reagendacion from "../models/Reagendacion.js";
import Profesor from "../models/Profesor.js";
import SesionClase from "../models/SesionClase.js";
import Curso from "../models/Curso.js";
import { generarId } from "../utils/generarId.js";
import { registrarCambioProfesorGrupo, obtenerAsignacionProfesorEnFecha } from "../utils/asignacionesProfesor.js";
import { parseFechaFlexible } from "../utils/parseFechas.js";
import { parseFechaCalendario, fechaHoyCalendarioMexico } from "../utils/fechasCalendario.js";
import { inscripcionCuentaParaCalendario } from "../utils/inscripcionCalendario.js";
import {
  crearOActualizarPagoDeInscripcion,
  normalizarDatosPago,
  validarMesPrimerCobro,
} from "../utils/pagos.js";

const normalizarHoraClase = (hora) => {
  const texto = String(hora || "").trim();
  const match = texto.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return texto;
  return `${String(match[1]).padStart(2, "0")}:${match[2]}`;
};

const router = express.Router();

const idGrupoDeDocumento = (grupo) =>
  String(grupo?.IdGrupo || grupo?.idGrupo || grupo?.GrupoId || "").trim();

const filtroInscripcionesPorGrupo = (idGrupo) => ({
  $or: [
    { grupoId: idGrupo },
    { GrupoId: idGrupo },
    { idGrupo: idGrupo },
    { IdGrupo: idGrupo },
  ],
});

// ===== GET / =====
router.get("/", async (req, res) => {
  try {
    const esAdmin = String(req.user?.rol || "").toLowerCase() === "admin";
    const filtro = esAdmin
      ? {}
      : { idProfesor: String(req.user?.idProfesor || ""), Estatus: "Activo" };
    if (!esAdmin && !filtro.idProfesor) {
      return res.status(403).json({ error: "La cuenta de profesor no tiene un profesor vinculado." });
    }
    const grupos = await Grupo.find(esAdmin ? {} : { Estatus: "Activo" }).lean();
    const fechaActual = parseFechaCalendario(fechaHoyCalendarioMexico());
    const visibles = esAdmin ? grupos : grupos.filter((grupo) =>
      obtenerAsignacionProfesorEnFecha(grupo, fechaActual)?.idProfesor === filtro.idProfesor
    );
    res.json(visibles.map((grupo) => {
      const asignacion = obtenerAsignacionProfesorEnFecha(grupo, fechaActual);
      return asignacion ? { ...grupo, idProfesor: asignacion.idProfesor, nombreProfesor: asignacion.nombreProfesor } : grupo;
    }));
  } catch (error) {
    console.error("ERROR GET GRUPOS:", error);
    res.status(500).json({ error: "Error al obtener grupos" });
  }
});

// ===== GET /con-ocupacion =====
router.get("/con-ocupacion", async (req, res) => {
  try {
    const esAdmin = String(req.user?.rol || "").toLowerCase() === "admin";
    const filtro = esAdmin
      ? { Estatus: "Activo" }
      : { Estatus: "Activo", idProfesor: String(req.user?.idProfesor || "") };
    if (!esAdmin && !filtro.idProfesor) {
      return res.status(403).json({ error: "La cuenta de profesor no tiene un profesor vinculado." });
    }
    const gruposConsultados = await Grupo.find(esAdmin ? { Estatus: "Activo" } : { Estatus: "Activo" }).lean();
    const fechaActual = parseFechaCalendario(fechaHoyCalendarioMexico());
    const grupos = gruposConsultados
      .map((grupo) => {
        const asignacion = obtenerAsignacionProfesorEnFecha(grupo, fechaActual);
        return asignacion ? { ...grupo, idProfesor: asignacion.idProfesor, nombreProfesor: asignacion.nombreProfesor } : grupo;
      })
      .filter((grupo) => esAdmin || String(grupo.idProfesor || "") === filtro.idProfesor);
    const ids = grupos.map(g => g.IdGrupo);
    const inscripciones = await Inscripcion.aggregate([
      { $match: { grupoId: { $in: ids }, estatus: "Activa" } },
      { $group: { _id: "$grupoId", count: { $sum: 1 } } }
    ]);
    const ocupacionMap = {};
    inscripciones.forEach(item => { ocupacionMap[item._id] = item.count; });

    const resultado = grupos.map(g => ({
      ...g,
      alumnosInscritos: ocupacionMap[g.IdGrupo] || 0
    }));
    res.json(resultado);
  } catch (error) {
    console.error("ERROR /con-ocupacion:", error);
    res.status(500).json({ error: error.message });
  }
});

// ===== POST / (CREAR GRUPO) =====
router.post("/", requireRole("admin"), async (req, res) => {
  let idempotencyScope = "";
  let idempotencyKey = "";
  let requestFingerprint = "";
  try {
    const body = req.body || {};
    const {
      idCurso, nombreCurso, diaClase, horaClase,
      duracionClase = "2 horas", idProfesor, nombreProfesor,
      comentario, comentarioGrupo, capacidadMaxima, fechaCreacion,
      Estatus, estatus,
    } = body;
    idempotencyKey = String(req.get("Idempotency-Key") || body.idempotencyKey || "").trim();
    if (idempotencyKey && !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
      return res.status(400).json({ error: "La clave Idempotency-Key no tiene un formato válido." });
    }
    if (typeof nombreCurso !== "string" || !nombreCurso.trim() ||
        typeof diaClase !== "string" || !diaClase.trim() ||
        typeof horaClase !== "string" || !horaClase.trim()) {
      return res.status(400).json({ error: "Curso, día y hora son obligatorios." });
    }
    const fechaCreacionObj = parseFechaCalendario(fechaCreacion || fechaHoyCalendarioMexico());
    const datos = {
      idCurso: String(idCurso || ""),
      nombreCurso: nombreCurso.trim(),
      diaClase: diaClase.trim(),
      horaClase: horaClase.trim(),
      duracionClase: String(duracionClase || "2 horas"),
      idProfesor: String(idProfesor || ""),
      nombreProfesor: String(nombreProfesor || "").trim(),
      comentario: String(comentario ?? comentarioGrupo ?? "").trim(),
      CapacidadMaxima: Number(capacidadMaxima) || 8,
      Estatus: String(Estatus || estatus || "Activo"),
      fechaCreacion: fechaCreacionObj?.toISOString() || "",
    };
    const fingerprintData = { ...datos, fechaCreacion: fechaCreacion ? (fechaCreacionObj?.toISOString() || "") : "" };
    requestFingerprint = createHash("sha256").update(JSON.stringify(fingerprintData)).digest("hex");
    idempotencyScope = idempotencyKey
      ? `${String(req.user?.id || req.user?.usuario || "admin")}:POST:/grupos`
      : "";
    if (idempotencyKey) {
      const existente = await Grupo.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (existente) {
        if (existente.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        }
        return res.status(200).json({ ...existente, replayed: true });
      }
    }

    const nuevoIdGrupo = await generarId("grupo");
    const nuevoGrupo = new Grupo({
      ...datos,
      IdGrupo: nuevoIdGrupo,
      ...(idempotencyKey ? { idempotencyScope, idempotencyKey, requestFingerprint } : {}),
    });
    const guardado = await nuevoGrupo.save();
    return res.status(201).json({ ...guardado.toObject(), replayed: false });
  } catch (error) {
    if (error?.code === 11000 && idempotencyKey) {
      const existente = await Grupo.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (existente) {
        if (existente.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        }
        return res.status(200).json({ ...existente, replayed: true });
      }
    }
    console.error("ERROR POST GRUPOS:", error);
    res.status(500).json({ error: "Error al crear grupo", detalle: error.message });
  }
});

// ===== POST /crear-con-alumno (ya existe, omitimos para no repetir) =====
// (mantén tu código existente para /crear-con-alumno, no lo toco)

// ===== PATCH /:grupoId/comentario =====
router.patch("/:grupoId/comentario", requireRole("admin", "profesor"), async (req, res) => {
  try {
    const { grupoId } = req.params;
    const comentario = String(
      req.body?.comentario ?? req.body?.comentarioGrupo ?? ""
    ).trim();

    const grupoActual = await Grupo.findOne({
      $or: [{ IdGrupo: grupoId }, { idGrupo: grupoId }, { GrupoId: grupoId }],
    }).lean();
    if (!grupoActual) {
      return res.status(404).json({ error: "No se encontró el grupo" });
    }
    const asignacionActual = obtenerAsignacionProfesorEnFecha(
      grupoActual,
      parseFechaCalendario(fechaHoyCalendarioMexico())
    );
    if (String(req.user?.rol || "").toLowerCase() !== "admin" &&
        String(asignacionActual?.idProfesor || "") !== String(req.user?.idProfesor || "")) {
      return res.status(403).json({ error: "Solo puedes editar el comentario de tus propios grupos." });
    }

    const grupo = await Grupo.findOneAndUpdate(
      {
        $or: [{ IdGrupo: grupoId }, { idGrupo: grupoId }, { GrupoId: grupoId }],
      },
      { $set: { comentario } },
      { new: true }
    ).lean();

    if (!grupo) {
      return res.status(404).json({
        error: "No se encontró el grupo",
      });
    }

    res.status(200).json({
      ok: true,
      grupo,
    });
  } catch (error) {
    console.error("ERROR PATCH COMENTARIO GRUPO:", error);
    res.status(500).json({
      error: "Error al actualizar comentario del grupo",
      detalle: error.message,
    });
  }
});

// ===== PATCH /:grupoId/profesor =====
router.patch("/:grupoId/profesor", requireRole("admin"), async (req, res) => {
  try {
    const { grupoId } = req.params;
    const idProfesor = String(req.body?.idProfesor || "").trim();
    const fechaEfectiva = parseFechaCalendario(
      req.body?.fechaEfectiva || fechaHoyCalendarioMexico()
    );
    if (!fechaEfectiva) {
      return res.status(400).json({ error: "La fecha efectiva de asignación es inválida." });
    }
    const fechaActual = parseFechaCalendario(fechaHoyCalendarioMexico());
    if (fechaEfectiva > fechaActual) {
      return res.status(400).json({
        error: "Por ahora el cambio de profesor solo puede tener vigencia hoy o en una fecha pasada. La programación futura requiere un flujo de aprobación separado.",
      });
    }
    if (fechaEfectiva < fechaActual) {
      const sesionesPosteriores = await SesionClase.exists({
        idGrupo: grupoId,
        fecha: { $gte: fechaEfectiva },
      });
      if (sesionesPosteriores) {
        return res.status(409).json({
          error: "Hay sesiones registradas después de la fecha solicitada. La reasignación retroactiva requiere revisar asistencias y nómina antes de modificarla.",
        });
      }
    }

    let nombreProfesor = "";
    if (idProfesor) {
      const profesor = await Profesor.findOne({ idProfesor });
      if (!profesor) {
        return res.status(404).json({ error: "Maestro no encontrado" });
      }
      if (String(profesor.estatus || "Activo").toLowerCase() !== "activo") {
        return res.status(409).json({ error: "No se puede asignar un profesor inactivo." });
      }
      nombreProfesor = profesor.nombre;
    }

    const grupo = await Grupo.findOne({
      $or: [{ IdGrupo: grupoId }, { idGrupo: grupoId }, { GrupoId: grupoId }],
    });
    if (!grupo) {
      return res.status(404).json({ error: "No se encontró el grupo" });
    }

    const resultado = registrarCambioProfesorGrupo(grupo, {
      idProfesor,
      nombreProfesor,
      fechaEfectiva,
      fechaActual,
      usuario: req.user?.usuario || "admin",
    });
    await grupo.save();

    res.status(200).json({
      ok: true,
      mensaje: resultado.changed
        ? "Profesor reasignado. La asignación anterior quedó cerrada y su historial se conservó."
        : "El profesor del grupo ya estaba asignado.",
      fechaEfectiva: fechaEfectiva.toISOString(),
      grupo,
    });
  } catch (error) {
    console.error("ERROR PATCH PROFESOR GRUPO:", error);
    res.status(400).json({
      error: error.message || "Error al reasignar el profesor del grupo",
    });
  }
});

// ===== PATCH /:grupoId/curso =====
router.patch("/:grupoId/curso", requireRole("admin"), async (req, res) => {
  try {
    const { grupoId } = req.params;
    const idCurso = String(req.body?.idCurso || "").trim();

    if (!idCurso) {
      return res.status(400).json({ error: "Falta el curso a asignar" });
    }

    const curso = await Curso.findOne({ idCurso });
    if (!curso) {
      return res.status(404).json({ error: "Curso no encontrado" });
    }

    const grupo = await Grupo.findOneAndUpdate(
      {
        $or: [{ IdGrupo: grupoId }, { idGrupo: grupoId }, { GrupoId: grupoId }],
      },
      { $set: { idCurso: curso.idCurso, nombreCurso: curso.nombreCurso } },
      { new: true }
    ).lean();

    if (!grupo) {
      return res.status(404).json({ error: "No se encontró el grupo" });
    }

    res.status(200).json({ ok: true, grupo });
  } catch (error) {
    console.error("ERROR PATCH CURSO GRUPO:", error);
    res.status(500).json({
      error: "Error al reasignar el curso del grupo",
      detalle: error.message,
    });
  }
});

// ===== DELETE /:grupoId =====
router.delete("/:grupoId", requireRole("admin"), async (req, res) => {
  try {
    const { grupoId } = req.params;

    const grupo = await Grupo.findOne({
      $or: [{ IdGrupo: grupoId }, { idGrupo: grupoId }, { GrupoId: grupoId }],
    });

    if (!grupo) {
      return res.status(404).json({
        error: "No se encontró el grupo",
      });
    }

    const idGrupoCanonico = idGrupoDeDocumento(grupo) || String(grupoId).trim();
    const filtroGrupo = filtroInscripcionesPorGrupo(idGrupoCanonico);

    const inscripciones = await Inscripcion.find(filtroGrupo).lean();
    const inscripcionesActivas = inscripciones.filter(inscripcionCuentaParaCalendario);

    if (inscripcionesActivas.length > 0) {
      return res.status(409).json({
        error:
          "No se puede eliminar el grupo porque tiene alumnos activos en el calendario",
        alumnosInscritos: inscripcionesActivas.length,
        alumnos: inscripcionesActivas.map((ins) => ({
          idAlumno: ins.idAlumno,
          nombreAlumno: ins.nombreAlumno,
          estatus: ins.estatus || "Activa",
        })),
      });
    }

    const reagendacionesRelacionadas = await Reagendacion.find({
      $or: [
        { idGrupoOrigen: idGrupoCanonico },
        { IdgrupoOrigen: idGrupoCanonico },
        { idGrupoNuevo: idGrupoCanonico },
        { IdgrupoNuevo: idGrupoCanonico },
      ],
    }).lean();

    const reagendacionesActivas = reagendacionesRelacionadas.filter(
      (r) => String(r.estatus || "reagendado").toLowerCase() !== "cancelado"
    );

    if (reagendacionesActivas.length > 0) {
      return res.status(409).json({
        error:
          "No se puede eliminar el grupo porque tiene reagendaciones activas. Elimínalas desde el calendario primero.",
        reagendacionesRelacionadas: reagendacionesActivas.length,
      });
    }

    // Baja lógica: no borrar inscripciones históricas ni referencias de pagos.
    grupo.Estatus = "Inactivo";
    await grupo.save();

    res.status(200).json({
      ok: true,
      mensaje: "Grupo desactivado. Se conservaron inscripciones, asistencias, cargos y abonos históricos.",
      grupoDesactivado: grupo,
      inscripcionesHistoricasConservadas: inscripciones.length,
    });
  } catch (error) {
    console.error("ERROR DELETE GRUPO:", error);
    res.status(500).json({
      error: "Error al eliminar grupo",
      detalle: error.message,
    });
  }
});

// ============================================================
// EDITAR GRUPO (VALIDACIÓN MODIFICADA: PERMITE CAMBIAR CURSO)
// ============================================================
router.patch("/:grupoId", requireRole("admin"), async (req, res) => {
  try {
    const { grupoId } = req.params;
    const {
      idCurso,
      nombreCurso,
      diaClase,
      horaClase,
      duracionClase,
      idProfesor,
      nombreProfesor,
      comentario,
      CapacidadMaxima,
      Estatus,
    } = req.body;

    // Buscar el grupo actual
    const grupo = await Grupo.findOne({
      $or: [{ IdGrupo: grupoId }, { idGrupo: grupoId }, { GrupoId: grupoId }],
    });
    if (!grupo) {
      return res.status(404).json({ error: "Grupo no encontrado" });
    }

    // --- VALIDACIONES ---

    // 1. Si se intenta desactivar, verificar que no haya alumnos activos
    if (Estatus === "Inactivo" && grupo.Estatus !== "Inactivo") {
      const activos = await Inscripcion.countDocuments({
        grupoId: grupo.IdGrupo,
        estatus: "Activa",
      });
      if (activos > 0) {
        return res.status(409).json({
          error: "No se puede desactivar el grupo porque tiene alumnos activos",
          alumnosInscritos: activos,
        });
      }
    }

    // 2. VALIDACIÓN DE CAPACIDAD (solo bloquea si la capacidad cambia a un valor menor)
    //    PERMITE CAMBIAR EL CURSO (comentado)
    if (grupo.Estatus === "Activo") {
      const activos = await Inscripcion.countDocuments({
        grupoId: grupo.IdGrupo,
        estatus: "Activa",
      });

      if (activos > 0) {
        // *** CAMBIO: PERMITIR CAMBIO DE CURSO (comentamos la validación de curso) ***
        // let cursoCambia = false;
        // if (idCurso !== undefined && String(idCurso) !== String(grupo.idCurso)) {
        //   cursoCambia = true;
        // }
        // if (nombreCurso !== undefined && idCurso === undefined && nombreCurso !== grupo.nombreCurso) {
        //   cursoCambia = true;
        // }

        // Solo bloqueamos si la capacidad cambia a un valor menor (para proteger integridad)
        const capacidadCambia =
          CapacidadMaxima !== undefined && Number(CapacidadMaxima) < Number(grupo.CapacidadMaxima);

        if (capacidadCambia) {
          return res.status(409).json({
            error: "No se puede reducir la capacidad de un grupo con alumnos activos",
          });
        }

        // Si la capacidad aumenta o se mantiene, se permite
      }
    }

    // --- Construir updateData ---
    const updateData = {};

    if (idCurso !== undefined) {
      const curso = await Curso.findOne({ idCurso });
      if (!curso) {
        return res.status(404).json({ error: "Curso no encontrado" });
      }
      updateData.idCurso = idCurso;
      updateData.nombreCurso = curso.nombreCurso;
    } else if (nombreCurso !== undefined) {
      updateData.nombreCurso = nombreCurso;
    }

    let profesorDestino = null;
    if (idProfesor !== undefined) {
      if (String(idProfesor || "").trim()) {
        profesorDestino = await Profesor.findOne({ idProfesor: String(idProfesor).trim() });
        if (!profesorDestino) {
          return res.status(404).json({ error: "Profesor no encontrado" });
        }
        if (String(profesorDestino.estatus || "Activo").toLowerCase() !== "activo") {
          return res.status(409).json({ error: "No se puede asignar un profesor inactivo." });
        }
      }
    } else if (nombreProfesor !== undefined) {
      updateData.nombreProfesor = nombreProfesor;
    }

    if (diaClase !== undefined) updateData.diaClase = diaClase;
    if (horaClase !== undefined) updateData.horaClase = horaClase;
    if (duracionClase !== undefined) updateData.duracionClase = duracionClase;
    if (comentario !== undefined) updateData.comentario = comentario;
    if (CapacidadMaxima !== undefined) updateData.CapacidadMaxima = CapacidadMaxima;
    if (Estatus !== undefined) updateData.Estatus = Estatus;

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({ error: "No se enviaron campos para actualizar" });
    }

    // Cambios de profesor con vigencia: no sobrescribir la asignación histórica.
    if (idProfesor !== undefined) {
      const fechaEfectiva = parseFechaCalendario(
        req.body?.fechaEfectiva || fechaHoyCalendarioMexico()
      );
      if (!fechaEfectiva) {
        return res.status(400).json({ error: "La fecha efectiva de asignación es inválida." });
      }
      const fechaActual = parseFechaCalendario(fechaHoyCalendarioMexico());
      if (fechaEfectiva > fechaActual) {
        return res.status(400).json({
          error: "Por ahora el cambio de profesor solo puede tener vigencia hoy o en una fecha pasada. La programación futura requiere un flujo de aprobación separado.",
        });
      }
      if (fechaEfectiva < fechaActual) {
        const sesionesPosteriores = await SesionClase.exists({
          idGrupo: grupo.IdGrupo || grupo.idGrupo,
          fecha: { $gte: fechaEfectiva },
        });
        if (sesionesPosteriores) {
          return res.status(409).json({
            error: "Hay sesiones registradas después de la fecha solicitada. La reasignación retroactiva requiere revisar asistencias y nómina antes de modificarla.",
          });
        }
      }
      registrarCambioProfesorGrupo(grupo, {
        idProfesor: profesorDestino?.idProfesor || "",
        nombreProfesor: profesorDestino?.nombre || "",
        fechaEfectiva,
        fechaActual: parseFechaCalendario(fechaHoyCalendarioMexico()),
        usuario: req.user?.usuario || "admin",
      });
    }

    Object.assign(grupo, updateData);
    const grupoActualizado = await grupo.save();

    res.status(200).json({
      ok: true,
      mensaje: "Grupo actualizado correctamente; los cambios de profesor conservan su vigencia histórica.",
      grupo: grupoActualizado,
    });
  } catch (error) {
    console.error("ERROR PATCH GRUPO GENERAL:", error);
    res.status(500).json({
      error: "Error al actualizar el grupo",
      detalle: error.message,
    });
  }
});

export default router;