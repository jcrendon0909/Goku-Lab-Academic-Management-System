import express from "express";
import mongoose from "mongoose";
import { createHash } from "node:crypto";
import { requireRole } from "../middleware/auth.js";
import Alumno from "../models/Alumno.js";
import Inscripcion from "../models/Inscripcion.js";
import Pago from "../models/Pago.js";
import Abono from "../models/Abono.js";
import Grupo from "../models/Grupo.js";
import { generarId } from "../utils/generarId.js";
import { parseFechaCalendario, fechaHoyCalendarioMexico } from "../utils/fechasCalendario.js";
import { obtenerAsignacionProfesorEnFecha } from "../utils/asignacionesProfesor.js";
import { sincronizarPagosDesdeInscripciones } from "./pagos.js";
import { obtenerPagoIdsConAbonos } from "../utils/pagosConAbonos.js";

const router = express.Router();

function escaparRegex(valor) {
  const especiales = new Set([".", "*", "+", "?", "^", "$", "{", "}", "(", ")", "|", "[", "]", "\\"]);
  return String(valor).split("").map((caracter) =>
    especiales.has(caracter) ? "\\" + caracter : caracter
  ).join("");
}
async function gruposPermitidosProfesor(req) {
  if (String(req.user?.rol || "").toLowerCase() === "admin") return null;
  const idProfesor = String(req.user?.idProfesor || "");
  if (!idProfesor) return [];
  const grupos = await Grupo.find({ Estatus: "Activo" }).select("IdGrupo idProfesor nombreProfesor fechaCreacion createdAt historialProfesores").lean();
  const hoy = parseFechaCalendario(fechaHoyCalendarioMexico());
  return grupos.filter((grupo) => obtenerAsignacionProfesorEnFecha(grupo, hoy)?.idProfesor === idProfesor)
    .map((grupo) => grupo.IdGrupo).filter(Boolean);
}

// GET / - Obtener todos los alumnos (con conteo de cursos activos y búsqueda)
router.get("/", async (req, res) => {
  try {
    const { q } = req.query;
    const gruposPermitidos = await gruposPermitidosProfesor(req);
    let filtro = {};
    if (q) {
      const busqueda = escaparRegex(q);
      filtro.$or = [
        { idAlumno: { $regex: busqueda, $options: "i" } },
        { nombreAlumno: { $regex: busqueda, $options: "i" } },
        { telefono: { $regex: busqueda, $options: "i" } },
      ];
    }
    if (gruposPermitidos !== null) {
      const alumnosPermitidos = gruposPermitidos.length
        ? await Inscripcion.distinct("idAlumno", {
            grupoId: { $in: gruposPermitidos },
            estatus: "Activa",
          })
        : [];
      filtro.idAlumno = { $in: alumnosPermitidos };
    }

    const alumnos = await Alumno.aggregate([
      { $match: filtro },
      {
        $lookup: {
          from: "inscripciones",
          let: { idAlumno: "$idAlumno" },
          pipeline: [
            {
              $match: {
                $expr: { $eq: ["$idAlumno", "$$idAlumno"] },
                estatus: "Activa",
                ...(gruposPermitidos !== null ? { grupoId: { $in: gruposPermitidos } } : {}),
              }
            },
            { $count: "total" }
          ],
          as: "cursosActivosData"
        }
      },
      {
        $addFields: {
          cursosActivos: { 
            $ifNull: [ { $arrayElemAt: ["$cursosActivosData.total", 0] }, 0 ] 
          }
        }
      },
      { $project: gruposPermitidos === null ? { cursosActivosData: 0 } : { cursosActivosData: 0, descuento: 0, notasInternas: 0 } }
    ]);

    res.json(alumnos);
  } catch (error) {
    console.error("❌ GET /alumnos:", error);
    res.status(500).json({ error: error.message });
  }
});

// POST / - Crear un alumno
router.post("/", requireRole("admin"), async (req, res) => {
  let idempotencyScope = "";
  let idempotencyKey = "";
  let requestFingerprint = "";
  try {
    const body = req.body || {};
    const { nombreAlumno, telefono, tutor, observaciones, email, fechaNacimiento, descuento, notasInternas } = body;
    idempotencyKey = String(req.get("Idempotency-Key") || body.idempotencyKey || "").trim();
    if (idempotencyKey && !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
      return res.status(400).json({ error: "La clave Idempotency-Key no tiene un formato válido." });
    }
    if (typeof nombreAlumno !== "string" || !nombreAlumno.trim()) {
      return res.status(400).json({ error: "El nombre es obligatorio" });
    }
    const datos = {
      nombreAlumno: nombreAlumno.trim(),
      telefono: String(telefono || ""),
      tutor: String(tutor || ""),
      observaciones: String(observaciones || ""),
      email: String(email || ""),
      fechaNacimiento: fechaNacimiento ? String(fechaNacimiento) : null,
      descuento: Number(descuento || 0),
      notasInternas: String(notasInternas || ""),
    };
    requestFingerprint = createHash("sha256").update(JSON.stringify(datos)).digest("hex");
    idempotencyScope = idempotencyKey
      ? `${String(req.user?.id || req.user?.usuario || "admin")}:POST:/alumnos`
      : "";
    if (idempotencyKey) {
      const existente = await Alumno.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (existente) {
        if (existente.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        }
        return res.status(200).json({ ...existente, replayed: true });
      }
    }
    const idAlumno = await generarId("alumno");
    const nuevoAlumno = new Alumno({
      ...datos,
      idAlumno,
      estatus: "Activo",
      ...(idempotencyKey ? { idempotencyScope, idempotencyKey, requestFingerprint } : {}),
    });
    await nuevoAlumno.save();
    return res.status(201).json({ ...nuevoAlumno.toObject(), replayed: false });
  } catch (error) {
    if (error?.code === 11000 && idempotencyKey) {
      const existente = await Alumno.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (existente) {
        if (existente.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        }
        return res.status(200).json({ ...existente, replayed: true });
      }
    }
    console.error("❌ POST /alumnos:", error);
    res.status(500).json({ error: error.message });
  }
});

// GET /:idAlumno - Obtener un alumno
router.get("/:idAlumno", async (req, res) => {
  try {
    const { idAlumno } = req.params;
    const gruposPermitidos = await gruposPermitidosProfesor(req);
    if (gruposPermitidos !== null) {
      const pertenece = gruposPermitidos.length
        ? await Inscripcion.exists({
            idAlumno,
            grupoId: { $in: gruposPermitidos },
            estatus: "Activa",
          })
        : false;
      if (!pertenece) {
        return res.status(403).json({ error: "No tienes permisos para consultar este alumno." });
      }
    }
    const consultaAlumno = Alumno.findOne({ idAlumno });
    const alumno = gruposPermitidos === null
      ? await consultaAlumno.lean()
      : await consultaAlumno.select("idAlumno nombreAlumno telefono tutor observaciones estatus email fechaNacimiento").lean();
    if (!alumno) return res.status(404).json({ error: "Alumno no encontrado" });
    res.json(alumno);
  } catch (error) {
    console.error("❌ GET /alumnos/:idAlumno:", error);
    res.status(500).json({ error: error.message });
  }
});

// PATCH /:idAlumno - Actualizar alumno (incluye nombre y cascada)
router.patch("/:idAlumno", requireRole("admin"), async (req, res) => {
  const session = await mongoose.startSession();
  let alumnoActualizado;
  try {
    await session.withTransaction(async () => {
      const { idAlumno } = req.params;
      const { nombreAlumno, telefono, tutor, observaciones, estatus } = req.body;
      const alumnoActual = await Alumno.findOne({ idAlumno }).session(session);
      if (!alumnoActual) {
        const error = new Error("Alumno no encontrado");
        error.status = 404;
        throw error;
      }
      if (estatus !== undefined && estatus !== alumnoActual.estatus) {
        const error = new Error("El estatus se cambia mediante las acciones Desactivar o Activar para conservar el historial.");
        error.status = 400;
        throw error;
      }
      if (nombreAlumno !== undefined && (typeof nombreAlumno !== "string" || !nombreAlumno.trim())) {
        const error = new Error("El nombre del alumno no es válido.");
        error.status = 400;
        throw error;
      }

      const updateData = {};
      if (nombreAlumno !== undefined) updateData.nombreAlumno = nombreAlumno.trim();
      if (telefono !== undefined) updateData.telefono = telefono;
      if (tutor !== undefined) updateData.tutor = tutor;
      if (observaciones !== undefined) updateData.observaciones = observaciones;

      alumnoActualizado = await Alumno.findOneAndUpdate(
        { idAlumno },
        { $set: updateData },
        { new: true, runValidators: true, session }
      );
      if (!alumnoActualizado) {
        const error = new Error("Alumno no encontrado");
        error.status = 404;
        throw error;
      }

      if (nombreAlumno !== undefined) {
        await Inscripcion.updateMany(
          { idAlumno },
          { $set: { nombreAlumno: nombreAlumno.trim() } },
          { session }
        );
        await Pago.updateMany(
          { idAlumno },
          { $set: { nombreAlumno: nombreAlumno.trim() } },
          { session }
        );
        await Abono.updateMany(
          { idAlumno },
          { $set: { nombreAlumno: nombreAlumno.trim() } },
          { session }
        );
      }
    });

    res.json(alumnoActualizado);
  } catch (error) {
    console.error("❌ PATCH /alumnos/:idAlumno:", error);
    res.status(error.status || 500).json({ error: error.message });
  } finally {
    await session.endSession();
  }
});

// PATCH /:idAlumno/reactivar - Reactivar solo el registro maestro; no reabre inscripciones anteriores.
router.patch("/:idAlumno/reactivar", requireRole("admin"), async (req, res) => {
  try {
    const { idAlumno } = req.params;
    const alumno = await Alumno.findOne({ idAlumno });
    if (!alumno) return res.status(404).json({ error: "Alumno no encontrado" });
    if (alumno.estatus === "Activo") {
      return res.json({ ok: true, mensaje: "El alumno ya está activo.", alumno });
    }

    alumno.estatus = "Activo";
    await alumno.save();
    res.json({
      ok: true,
      mensaje: "Alumno reactivado. Sus inscripciones anteriores permanecen de baja; crea una nueva inscripción para continuar.",
      alumno,
    });
  } catch (error) {
    console.error("❌ PATCH /alumnos/:idAlumno/reactivar:", error);
    res.status(500).json({ error: error.message });
  }
});

// DELETE /:idAlumno - Desactivación lógica; nunca borrar alumno con historial.
router.delete("/:idAlumno", requireRole("admin"), async (req, res) => {
  try {
    const { idAlumno } = req.params;
    const activas = await Inscripcion.countDocuments({
      idAlumno,
      estatus: { $in: ["Activa", "activa", "ACTIVA", "Inactiva", "inactiva"] },
    });
    if (activas > 0) {
      return res.status(409).json({
        error: "Primero da de baja los cursos activos del alumno.",
        inscripcionesActivas: activas,
      });
    }

    const alumno = await Alumno.findOne({ idAlumno });
    if (!alumno) return res.status(404).json({ error: "Alumno no encontrado" });

    alumno.estatus = "Inactivo";
    await alumno.save();
    res.json({
      ok: true,
      mensaje: "Alumno desactivado. Se conservaron inscripciones, cargos y abonos históricos.",
    });
  } catch (error) {
    console.error("❌ DELETE /alumnos/:idAlumno:", error);
    res.status(500).json({ error: error.message });
  }
});

// ✅ PATCH /:idAlumno/desactivar - Desactivar un alumno (baja lógica)
router.patch("/:idAlumno/desactivar", requireRole("admin"), async (req, res) => {
  const session = await mongoose.startSession();
  let resultado;
  try {
    await session.withTransaction(async () => {
      const { idAlumno } = req.params;
      const alumno = await Alumno.findOne({ idAlumno }).session(session);
      if (!alumno) {
        const error = new Error("Alumno no encontrado");
        error.status = 404;
        throw error;
      }

      const fechaEfectiva = parseFechaCalendario(
        req.body?.fechaBaja || fechaHoyCalendarioMexico()
      );
      if (!fechaEfectiva) {
        const error = new Error("La fecha efectiva de baja es inválida.");
        error.status = 400;
        throw error;
      }
      const motivo = String(req.body?.motivo || "Alumno desactivado").trim();

      const inscripcionesActivas = await Inscripcion.find({
        idAlumno,
        estatus: { $in: ["Activa", "activa", "ACTIVA", "Inactiva", "inactiva"] },
      }).session(session);

      for (const inscripcion of inscripcionesActivas) {
        const fechaInicioInscripcion = parseFechaCalendario(
          inscripcion.fechaInicioPago || inscripcion.fechaInscripcion
        );
        if (fechaInicioInscripcion && fechaEfectiva < fechaInicioInscripcion) {
          const error = new Error("La fecha de baja no puede ser anterior al inicio de alguna de las inscripciones del alumno.");
          error.status = 400;
          error.grupoId = inscripcion.grupoId;
          throw error;
        }
      }

      let pagosFuturosCancelados = 0;
      let pagosConAbonosPendientesRevision = 0;
      for (const inscripcion of inscripcionesActivas) {
        const estatusAnterior = inscripcion.estatus;
        inscripcion.estatus = "Baja";
        inscripcion.fechaBaja = fechaEfectiva;
        inscripcion.motivoBaja = motivo;
        inscripcion.historialModificaciones = inscripcion.historialModificaciones || [];
        inscripcion.historialModificaciones.push({
          fecha: new Date(),
          usuario: req.user?.usuario || "admin",
          cambios: {
            estatus: { de: estatusAnterior, a: "Baja" },
            fechaBaja: fechaEfectiva,
            motivoBaja: motivo,
          },
        });
        await inscripcion.save({ session });

        const pagosConAbonos = await obtenerPagoIdsConAbonos({
          idAlumno,
          grupoId: inscripcion.grupoId,
        }, session);
        const filtroFuturos = {
          idAlumno,
          grupoId: inscripcion.grupoId,
          activo: { $ne: false },
          fechaInicioPago: { $gt: fechaEfectiva },
        };
        const cancelados = await Pago.updateMany(
          {
            ...filtroFuturos,
            estatus: "Pendiente",
            pagoId: { $nin: pagosConAbonos },
          },
          {
            $set: {
              activo: false,
              estatus: "Cancelado",
              fechaBaja: new Date(),
            },
          },
          { session }
        );
        pagosFuturosCancelados += cancelados.modifiedCount || 0;
        pagosConAbonosPendientesRevision += await Pago.countDocuments({
          ...filtroFuturos,
          pagoId: { $in: pagosConAbonos },
        }).session(session);
      }

      alumno.estatus = "Inactivo";
      await alumno.save({ session });
      await sincronizarPagosDesdeInscripciones({ session });

      resultado = {
        ok: true,
        mensaje: "Alumno desactivado; se conservaron los movimientos históricos.",
        inscripcionesDadasDeBaja: inscripcionesActivas.length,
        pagosFuturosCancelados,
        pagosConAbonosPendientesRevision,
      };
    });

    res.json(resultado);
  } catch (error) {
    console.error("❌ PATCH /alumnos/:idAlumno/desactivar:", error);
    res.status(error.status || 500).json({
      error: error.message,
      ...(error.grupoId ? { grupoId: error.grupoId } : {}),
    });
  } finally {
    await session.endSession();
  }
});

export default router;