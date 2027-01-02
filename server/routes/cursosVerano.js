import express from "express";
import mongoose from "mongoose";
import { createHash } from "node:crypto";
import { requireRole } from "../middleware/auth.js";
import CursoVerano from "../models/CursoVerano.js";
import AsignacionProfesorVerano from "../models/AsignacionProfesorVerano.js";
import InscripcionVerano from "../models/InscripcionVerano.js";
import PagoExperience from "../models/PagoExperience.js";
import { resolverTotalPagadoExperience, requiereConfirmacionReemplazoHistorico } from "../utils/ingresosExperience.js";
import { parseFechaCalendario } from "../utils/fechasCalendario.js";
import Profesor from "../models/Profesor.js";
import Counter from "../models/Counter.js";
import { generarId } from "../utils/generarId.js";

const router = express.Router();

// Datos financieros y operaciones administrativas: acceso exclusivo de administradores.
router.use(requireRole("admin"));

// Asegura que el contador arranque después del último ID ya existente.
async function generarIdCursoVeranoSeguro() {
  const cursos = await CursoVerano.find().select("idCursoVerano").lean();
  let maxActual = 0;
  for (const curso of cursos) {
    const match = String(curso.idCursoVerano || "").match(/(\d+)\s*$/);
    if (match) maxActual = Math.max(maxActual, parseInt(match[1], 10));
  }

  await Counter.findOneAndUpdate(
    { nombre: "cursoVerano" },
    { $max: { secuencia: maxActual } },
    { upsert: true }
  );

  return generarId("cursoVerano");
}

// ============================================================
// CURSOS
// ============================================================

router.get("/", async (req, res) => {
  try {
    const cursos = await CursoVerano.find().sort({ año: -1, fechaInicio: -1 });
    res.json(cursos);
  } catch (error) {
    console.error("❌ GET /cursosVerano:", error);
    res.status(500).json({ error: error.message });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const curso = await CursoVerano.findOne({ idCursoVerano: id });
    if (!curso) {
      return res.status(404).json({ error: "Curso no encontrado" });
    }
    res.json(curso);
  } catch (error) {
    console.error("❌ GET /cursosVerano/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

router.post("/", async (req, res) => {
  let idempotencyKey = "";
  let idempotencyScope = "";
  let requestFingerprint = "";
  try {
    const body = req.body || {};
    idempotencyKey = String(req.get("Idempotency-Key") || body.idempotencyKey || "").trim();
    if (idempotencyKey && !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
      return res.status(400).json({ error: "La clave Idempotency-Key no tiene un formato válido." });
    }
    const fechaInicio = parseFechaCalendario(body.fechaInicio);
    const fechaFin = parseFechaCalendario(body.fechaFin);
    const datos = {
      nombre: String(body.nombre || "").trim(),
      modalidad: String(body.modalidad || "verano"),
      año: Number(body.año),
      fechaInicio: fechaInicio?.toISOString() || "",
      fechaFin: fechaFin?.toISOString() || "",
      descripcion: String(body.descripcion || ""),
      estatus: String(body.estatus || "activo"),
      profesorPrincipal: String(body.profesorPrincipal || ""),
    };
    requestFingerprint = createHash("sha256").update(JSON.stringify(datos)).digest("hex");
    idempotencyScope = idempotencyKey
      ? `${String(req.user?.id || req.user?.usuario || "admin")}:POST:/cursos-verano`
      : "";
    if (idempotencyKey) {
      const existente = await CursoVerano.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (existente) {
        if (existente.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        }
        return res.status(200).json({ ...existente, replayed: true });
      }
    }
    const idCursoVerano = await generarIdCursoVeranoSeguro();
    const nuevoCurso = new CursoVerano({
      ...datos,
      fechaInicio,
      fechaFin,
      idCursoVerano,
      ...(idempotencyKey ? { idempotencyScope, idempotencyKey, requestFingerprint } : {}),
    });
    await nuevoCurso.save();
    return res.status(201).json({ ...nuevoCurso.toObject(), replayed: false });
  } catch (error) {
    if (error?.code === 11000 && idempotencyKey) {
      const existente = await CursoVerano.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (existente) {
        if (existente.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        }
        return res.status(200).json({ ...existente, replayed: true });
      }
    }
    console.error("❌ POST /cursosVerano:", error);
    res.status(500).json({ error: error.message });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const curso = await CursoVerano.findOneAndUpdate(
      { idCursoVerano: id },
      req.body,
      { new: true }
    );
    if (!curso) {
      return res.status(404).json({ error: "Curso no encontrado" });
    }
    res.json(curso);
  } catch (error) {
    console.error("❌ PUT /cursosVerano/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

router.patch("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { estatus } = req.body;
    const curso = await CursoVerano.findOneAndUpdate(
      { idCursoVerano: id },
      { estatus },
      { new: true }
    );
    if (!curso) {
      return res.status(404).json({ error: "Curso no encontrado" });
    }
    res.json(curso);
  } catch (error) {
    console.error("❌ PATCH /cursosVerano/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const inscripciones = await InscripcionVerano.countDocuments({ idCursoVerano: id });
    if (inscripciones > 0) {
      return res.status(409).json({ error: "No se puede eliminar un curso con alumnos inscritos." });
    }
    const asignaciones = await AsignacionProfesorVerano.countDocuments({ idCursoVerano: id });
    if (asignaciones > 0) {
      return res.status(409).json({ error: "No se puede eliminar un curso que conserva asignaciones de profesores. Elimina o cierra primero esas asignaciones." });
    }
    const curso = await CursoVerano.findOneAndDelete({ idCursoVerano: id });
    if (!curso) {
      return res.status(404).json({ error: "Curso no encontrado" });
    }
    res.json({ ok: true, mensaje: "Curso eliminado" });
  } catch (error) {
    console.error("❌ DELETE /cursosVerano/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// ASIGNACIONES DE PROFESORES
// ============================================================

router.get("/:id/asignaciones", async (req, res) => {
  try {
    const { id } = req.params;
    const asignaciones = await AsignacionProfesorVerano.find({ idCursoVerano: id });
    res.json(asignaciones);
  } catch (error) {
    console.error("❌ GET /cursosVerano/:id/asignaciones:", error);
    res.status(500).json({ error: error.message });
  }
});

router.post("/asignaciones", async (req, res) => {
  let idempotencyKey = "";
  let idempotencyScope = "";
  let requestFingerprint = "";
  try {
    const body = req.body || {};
    idempotencyKey = String(req.get("Idempotency-Key") || body.idempotencyKey || "").trim();
    if (idempotencyKey && !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
      return res.status(400).json({ error: "La clave Idempotency-Key no tiene un formato válido." });
    }
    const datos = {
      idCursoVerano: String(body.idCursoVerano || "").trim(),
      idProfesor: String(body.idProfesor || "").trim(),
      nombreProfesor: String(body.nombreProfesor || "").trim(),
      dias: Array.isArray(body.dias) ? body.dias.map(Number) : [],
      horasPorDia: Number(body.horasPorDia),
      costoHora: Number(body.costoHora || 0),
      semanas: Number(body.semanas),
    };
    if (!datos.idCursoVerano || !datos.idProfesor || !datos.dias.length) {
      return res.status(400).json({ error: "Curso, profesor y días de asignación son obligatorios." });
    }
    requestFingerprint = createHash("sha256").update(JSON.stringify(datos)).digest("hex");
    idempotencyScope = idempotencyKey
      ? `${String(req.user?.id || req.user?.usuario || "admin")}:POST:/cursos-verano/asignaciones`
      : "";
    if (idempotencyKey) {
      const existente = await AsignacionProfesorVerano.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (existente) {
        if (existente.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        }
        return res.status(200).json({ ...existente, replayed: true });
      }
    }
    const nuevaAsignacion = new AsignacionProfesorVerano({
      ...datos,
      ...(idempotencyKey ? { idempotencyScope, idempotencyKey, requestFingerprint } : {}),
    });
    await nuevaAsignacion.save();
    return res.status(201).json({ ...nuevaAsignacion.toObject(), replayed: false });
  } catch (error) {
    if (error?.code === 11000) {
      if (idempotencyKey) {
        const existente = await AsignacionProfesorVerano.findOne({ idempotencyScope, idempotencyKey }).lean();
        if (existente) {
          if (existente.requestFingerprint !== requestFingerprint) {
            return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
          }
          return res.status(200).json({ ...existente, replayed: true });
        }
      }
      const asignacionExistente = await AsignacionProfesorVerano.findOne({
        idCursoVerano: String(req.body?.idCursoVerano || "").trim(),
        idProfesor: String(req.body?.idProfesor || "").trim(),
      }).lean();
      if (asignacionExistente) {
        return res.status(409).json({ error: "Ya existe una asignación para este profesor en el curso.", code: "ASSIGNMENT_ALREADY_EXISTS" });
      }
    }
    console.error("❌ POST /cursosVerano/asignaciones:", error);
    res.status(500).json({ error: error.message });
  }
});

router.put("/asignaciones/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const asignacion = await AsignacionProfesorVerano.findByIdAndUpdate(
      id,
      req.body,
      { new: true }
    );
    if (!asignacion) {
      return res.status(404).json({ error: "Asignación no encontrada" });
    }
    res.json(asignacion);
  } catch (error) {
    console.error("❌ PUT /cursosVerano/asignaciones/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

router.delete("/asignaciones/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const asignacion = await AsignacionProfesorVerano.findById(id);
    if (!asignacion) {
      return res.status(404).json({ error: "Asignación no encontrada" });
    }
    const inscripciones = await InscripcionVerano.countDocuments({
      idCursoVerano: asignacion.idCursoVerano,
    });
    if (inscripciones > 0) {
      return res.status(409).json({
        error: "No se puede eliminar una asignación de profesor mientras existan inscripciones asociadas al curso.",
      });
    }
    await asignacion.deleteOne();
    res.json({ ok: true, mensaje: "Asignación eliminada" });
  } catch (error) {
    console.error("❌ DELETE /cursosVerano/asignaciones/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// INSCRIPCIONES
// ============================================================

router.get("/:id/inscripciones", async (req, res) => {
  try {
    const { id } = req.params;
    const inscripciones = await InscripcionVerano.find({ idCursoVerano: id }).lean();
    const ids = inscripciones.map((ins) => ins._id);
    const pagos = ids.length
      ? await PagoExperience.find({ inscripcionId: { $in: ids } }).sort({ fechaPago: 1, createdAt: 1 }).lean()
      : [];
    const pagosPorInscripcion = new Map();
    for (const pago of pagos) {
      const key = String(pago.inscripcionId);
      const lista = pagosPorInscripcion.get(key) || [];
      lista.push(pago);
      pagosPorInscripcion.set(key, lista);
    }
    res.json(inscripciones.map((ins) => {
      const movimientos = pagosPorInscripcion.get(String(ins._id)) || [];
      const usaHistorialPagos = ins.usaHistorialPagos || movimientos.length > 0;
      const pagosPorId = movimientos.length
        ? new Map([[String(ins._id), movimientos
          .filter((pago) => pago.activo !== false)
          .reduce((sum, pago) => sum + (pago.montoPago || 0), 0)]])
        : new Map();
      const totalPagado = resolverTotalPagadoExperience(ins, pagosPorId);
      return {
        ...ins,
        usaHistorialPagos,
        historialPagosIncompleto: ins.usaHistorialPagos === true && movimientos.length === 0,
        pagos: movimientos,
        totalPagado,
        saldoPendiente: Number.isFinite(ins.montoTotal) ? Math.max(0, ins.montoTotal - totalPagado) : null,
      };
    }));
  } catch (error) {
    console.error("❌ GET /cursosVerano/:id/inscripciones:", error);
    res.status(500).json({ error: error.message });
  }
});

router.post("/:id/inscripciones", async (req, res) => {
  const session = await mongoose.startSession();
  let respuesta;
  let idempotencyKey = "";
  let idempotencyScope = "";
  let requestFingerprint = "";
  try {
    const { id } = req.params;
    const { idAlumno, nombreAlumno, montoPago, montoTotal, semanasPagadas, fechaInicio, fechaFin, fechaPago, notas } = req.body || {};

    idempotencyKey = String(req.get("Idempotency-Key") || req.body?.idempotencyKey || "").trim();
    if (idempotencyKey && !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
      return res.status(400).json({ error: "La clave Idempotency-Key no tiene un formato válido." });
    }
    if (!idAlumno || typeof nombreAlumno !== "string" || !nombreAlumno.trim() ||
        montoPago === undefined || !fechaInicio || !fechaFin) {
      return res.status(400).json({ error: "Faltan campos obligatorios" });
    }
    const montoPagoNumero = Number(montoPago);
    const semanasNumero = Number(semanasPagadas);
    const montoTotalNumero = montoTotal === undefined || montoTotal === "" ? undefined : Number(montoTotal);
    if (!Number.isFinite(montoPagoNumero) || montoPagoNumero <= 0) {
      return res.status(400).json({ error: "El monto inicial debe ser un número mayor que cero." });
    }
    if (!Number.isInteger(semanasNumero) || semanasNumero < 1 || semanasNumero > 12) {
      return res.status(400).json({ error: "Las semanas pagadas deben ser un entero entre 1 y 12." });
    }
    if (montoTotalNumero !== undefined && (!Number.isFinite(montoTotalNumero) || montoTotalNumero < 0)) {
      return res.status(400).json({ error: "El monto total acordado es inválido." });
    }

    const fechaInicioObj = parseFechaCalendario(fechaInicio);
    const fechaFinObj = parseFechaCalendario(fechaFin);
    if (!fechaInicioObj || !fechaFinObj || fechaFinObj < fechaInicioObj) {
      return res.status(400).json({ error: "Rango de fechas inválido" });
    }
    const fechaPagoObj = parseFechaCalendario(fechaPago);
    if (!fechaPagoObj) return res.status(400).json({ error: "La fecha de cobro es obligatoria y debe ser válida" });

    const fingerprintData = {
      cursoId: String(id),
      idAlumno: String(idAlumno).trim(),
      nombreAlumno: nombreAlumno.trim(),
      montoPago: montoPagoNumero,
      montoTotal: montoTotalNumero ?? null,
      semanasPagadas: semanasNumero,
      fechaInicio: fechaInicioObj.toISOString(),
      fechaFin: fechaFinObj.toISOString(),
      fechaPago: fechaPagoObj.toISOString(),
      notas: String(notas || ""),
    };
    requestFingerprint = createHash("sha256").update(JSON.stringify(fingerprintData)).digest("hex");
    idempotencyScope = idempotencyKey
      ? `${String(req.user?.id || req.user?.usuario || "admin")}:POST:/cursos-verano/${id}/inscripciones`
      : "";

    const responderReplay = async (inscripcion) => {
      const pagoInicial = await PagoExperience.findOne({ inscripcionId: inscripcion._id })
        .sort({ createdAt: 1 }).lean();
      return res.status(200).json({
        ...inscripcion,
        pagos: pagoInicial ? [pagoInicial] : [],
        totalPagado: Number(pagoInicial?.montoPago) || 0,
        replayed: true,
      });
    };

    if (idempotencyKey) {
      const existente = await InscripcionVerano.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (existente) {
        if (existente.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        }
        return await responderReplay(existente);
      }
    }

    const curso = await CursoVerano.findOne({ idCursoVerano: id }).session(session);
    if (!curso) return res.status(404).json({ error: "Curso no encontrado" });

    await session.withTransaction(async () => {
      const nuevaInscripcion = new InscripcionVerano({
        ...(idempotencyKey ? { idempotencyScope, idempotencyKey, requestFingerprint } : {}),
        idCursoVerano: id,
        idAlumno,
        nombreAlumno: nombreAlumno.trim(),
        montoPago: montoPagoNumero,
        ...(montoTotalNumero !== undefined ? { montoTotal: montoTotalNumero } : {}),
        fechaPago: fechaPagoObj,
        semanasPagadas: semanasNumero,
        fechaInicio: fechaInicioObj,
        fechaFin: fechaFinObj,
        notas: String(notas || ""),
      });
      await nuevaInscripcion.save({ session });

      const pagoInicial = new PagoExperience({
        inscripcionId: nuevaInscripcion._id,
        idCursoVerano: id,
        idAlumno,
        nombreAlumno: nombreAlumno.trim(),
        montoPago: montoPagoNumero,
        fechaPago: fechaPagoObj,
        metodoPago: "Efectivo",
        notas: "Pago inicial registrado al crear la inscripción",
      });
      await pagoInicial.save({ session });

      nuevaInscripcion.usaHistorialPagos = true;
      await nuevaInscripcion.save({ session });
      respuesta = {
        inscripcion: nuevaInscripcion.toObject(),
        pagoInicial: pagoInicial.toObject(),
      };
    });

    return res.status(201).json({
      ...respuesta.inscripcion,
      pagos: [respuesta.pagoInicial],
      totalPagado: respuesta.pagoInicial.montoPago,
      replayed: false,
    });
  } catch (error) {
    if (error?.code === 11000 && idempotencyKey) {
      const existente = await InscripcionVerano.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (existente) {
        if (existente.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        }
        const pagoInicial = await PagoExperience.findOne({ inscripcionId: existente._id }).sort({ createdAt: 1 }).lean();
        return res.status(200).json({
          ...existente,
          pagos: pagoInicial ? [pagoInicial] : [],
          totalPagado: Number(pagoInicial?.montoPago) || 0,
          replayed: true,
        });
      }
    }
    console.error("❌ POST /cursosVerano/:id/inscripciones:", error);
    res.status(error.status || 500).json({ error: error.message });
  } finally {
    await session.endSession();
  }
});

router.put("/inscripciones/:inscripcionId", async (req, res) => {
  try {
    const { inscripcionId } = req.params;
    const { nombreAlumno, montoPago, semanasPagadas, fechaInicio, fechaFin, fechaPago, notas, montoTotal } = req.body;

    const inscripcion = await InscripcionVerano.findById(inscripcionId);
    if (!inscripcion) {
      return res.status(404).json({ error: "Inscripción no encontrada" });
    }

    if (nombreAlumno !== undefined) {
      if (typeof nombreAlumno !== "string" || !nombreAlumno.trim()) {
        return res.status(400).json({ error: "El nombre del alumno no puede estar vacío." });
      }
      inscripcion.nombreAlumno = nombreAlumno.trim();
    }
    if (montoPago !== undefined && inscripcion.usaHistorialPagos) {
      return res.status(400).json({ error: "Esta inscripción usa historial de pagos. Edita los movimientos, no el monto histórico." });
    }
    if (montoPago !== undefined) {
      const monto = Number(montoPago);
      if (!Number.isFinite(monto) || monto <= 0) return res.status(400).json({ error: "El monto debe ser un número mayor que cero." });
      inscripcion.montoPago = monto;
    }
    if (montoTotal !== undefined) {
      const total = montoTotal === null || montoTotal === "" ? undefined : Number(montoTotal);
      if (total !== undefined && (!Number.isFinite(total) || total < 0)) return res.status(400).json({ error: "Monto total inválido" });
      inscripcion.montoTotal = total;
    }
    if (semanasPagadas !== undefined) {
      const semanas = Number(semanasPagadas);
      if (!Number.isInteger(semanas) || semanas < 1 || semanas > 12) return res.status(400).json({ error: "Las semanas pagadas deben ser un entero entre 1 y 12." });
      inscripcion.semanasPagadas = semanas;
    }
    if (fechaPago !== undefined) {
      const parsed = parseFechaCalendario(fechaPago);
      if (!parsed) return res.status(400).json({ error: "Fecha de cobro inválida" });
      inscripcion.fechaPago = parsed;
    }
    if (fechaInicio) {
      const parsed = parseFechaCalendario(fechaInicio);
      if (!parsed) return res.status(400).json({ error: "Fecha de inicio inválida" });
      inscripcion.fechaInicio = parsed;
    }
    if (fechaFin) {
      const parsed = parseFechaCalendario(fechaFin);
      if (!parsed) return res.status(400).json({ error: "Fecha de fin inválida" });
      inscripcion.fechaFin = parsed;
    }
    if (inscripcion.fechaFin < inscripcion.fechaInicio) {
      return res.status(400).json({ error: "Rango de fechas inválido" });
    }
    if (notas !== undefined) inscripcion.notas = notas;

    await inscripcion.save();
    res.json({ ok: true, mensaje: "Inscripción actualizada", inscripcion });
  } catch (error) {
    console.error("❌ PUT /cursosVerano/inscripciones/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// HISTORIAL DE PAGOS DE EXPERIENCES
// ============================================================
router.post("/inscripciones/:inscripcionId/pagos", async (req, res) => {
  let session;
  let idempotencyKey = "";
  let idempotencyScope = "";
  let requestFingerprint = "";
  try {
    const { inscripcionId } = req.params;
    const { montoPago, fechaPago, metodoPago, referencia, notas, reemplazarHistorico, confirmarPosibleDuplicado } = req.body || {};

    idempotencyKey = String(req.get("Idempotency-Key") || req.body?.idempotencyKey || "").trim();
    if (idempotencyKey && !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
      return res.status(400).json({ error: "La clave Idempotency-Key no tiene un formato válido." });
    }
    if (reemplazarHistorico !== undefined && typeof reemplazarHistorico !== "boolean") {
      return res.status(400).json({ error: "La confirmación del historial debe ser verdadera o falsa." });
    }
    if (confirmarPosibleDuplicado !== undefined && typeof confirmarPosibleDuplicado !== "boolean") {
      return res.status(400).json({ error: "La confirmación de posible duplicado debe ser verdadera o falsa." });
    }

    const monto = Number(montoPago);
    const fecha = parseFechaCalendario(fechaPago);
    if (!Number.isFinite(monto) || monto <= 0) return res.status(400).json({ error: "El importe debe ser mayor que cero" });
    if (!fecha) return res.status(400).json({ error: "La fecha efectiva de cobro es obligatoria" });

    const metodoNormalizado = String(metodoPago || "Efectivo").trim() || "Efectivo";
    const referenciaNormalizada = String(referencia || "").trim();
    const notasNormalizadas = String(notas || "").trim();
    const reemplazar = reemplazarHistorico === true;
    idempotencyScope = idempotencyKey
      ? `${String(req.user?.usuario || "admin")}:POST:/cursos-verano/inscripciones/${inscripcionId}/pagos`
      : "";

    const huellaSolicitud = {
      inscripcionId: String(inscripcionId),
      montoPago: monto,
      fechaPago: fecha.toISOString(),
      metodoPago: metodoNormalizado,
      referencia: referenciaNormalizada,
      notas: notasNormalizadas,
      reemplazarHistorico: reemplazar,
    };
    requestFingerprint = createHash("sha256")
      .update(JSON.stringify(huellaSolicitud))
      .digest("hex");

    const pagoExistente = idempotencyKey
      ? await PagoExperience.findOne({ idempotencyScope, idempotencyKey }).lean()
      : null;
    if (pagoExistente) {
      if (pagoExistente.requestFingerprint !== requestFingerprint) {
        return res.status(409).json({
          error: "La clave de esta solicitud ya se utilizó con datos diferentes. Vuelve a iniciar el registro para crear una operación nueva.",
          code: "IDEMPOTENCY_KEY_REUSED",
        });
      }
      return res.status(200).json({
        message: "La solicitud ya había sido procesada; se devuelve el movimiento original.",
        pago: pagoExistente,
        replayed: true,
      });
    }

    session = await mongoose.startSession();
    let resultado;
    await session.withTransaction(async () => {
      // Serializa las altas de pagos de la misma inscripción, incluso si llegan
      // desde pestañas/sesiones distintas con claves idempotentes diferentes.
      const bloqueo = await InscripcionVerano.updateOne(
        { _id: inscripcionId },
        { $inc: { pagoExperienceLockVersion: 1 } },
        { session, timestamps: false }
      );
      if (!bloqueo.matchedCount) {
        const error = new Error("Inscripción no encontrada");
        error.status = 404;
        throw error;
      }

      const inscripcion = await InscripcionVerano.findById(inscripcionId).session(session);
      if (!inscripcion) {
        const error = new Error("Inscripción no encontrada");
        error.status = 404;
        throw error;
      }

      const pagoConMismaClave = idempotencyKey
        ? await PagoExperience.findOne({ idempotencyScope, idempotencyKey }).session(session).lean()
        : null;
      if (pagoConMismaClave) {
        if (pagoConMismaClave.requestFingerprint !== requestFingerprint) {
          const error = new Error("La clave de esta solicitud ya se utilizó con datos diferentes.");
          error.status = 409;
          error.code = "IDEMPOTENCY_KEY_REUSED";
          throw error;
        }
        resultado = { pago: pagoConMismaClave, replayed: true };
        return;
      }

      const movimientosPrevios = await PagoExperience.countDocuments({
        inscripcionId: inscripcion._id,
      }).session(session);
      const convertirHistorico = requiereConfirmacionReemplazoHistorico(inscripcion, movimientosPrevios);
      if (convertirHistorico && !reemplazar) {
        const error = new Error("Confirma la conversión del cobro histórico antes de registrar pagos separados");
        error.status = 409;
        throw error;
      }

      const fechaLimiteDuplicado = new Date(Date.now() - 120 * 1000);
      const pagoSimilar = await PagoExperience.findOne({
        inscripcionId: inscripcion._id,
        activo: { $ne: false },
        montoPago: monto,
        fechaPago: fecha,
        metodoPago: metodoNormalizado,
        referencia: referenciaNormalizada,
        createdAt: { $gte: fechaLimiteDuplicado },
      }).sort({ createdAt: -1 }).session(session).lean();

      if (pagoSimilar && confirmarPosibleDuplicado !== true) {
        const error = new Error("Ya existe un movimiento de pago muy similar registrado recientemente.");
        error.status = 409;
        error.code = "POSSIBLE_DUPLICATE";
        error.possibleDuplicate = {
          pagoId: String(pagoSimilar._id),
          montoPago: pagoSimilar.montoPago,
          fechaPago: pagoSimilar.fechaPago,
          metodoPago: pagoSimilar.metodoPago,
          referencia: pagoSimilar.referencia,
          createdAt: pagoSimilar.createdAt,
        };
        throw error;
      }

      if (convertirHistorico) {
        // Preservar el cobro original antes de crear el primer movimiento. Si el alta
        // falla, el reporte sigue usando este snapshot mientras el libro permanezca vacío.
        if (inscripcion.montoPagoHistoricoSnapshot === undefined) {
          inscripcion.montoPagoHistoricoSnapshot = inscripcion.montoPago;
        }
        if (inscripcion.fechaPagoHistoricoSnapshot === undefined) {
          inscripcion.fechaPagoHistoricoSnapshot = inscripcion.fechaPago;
        }
      }

      if (inscripcion.usaHistorialPagos !== true) inscripcion.usaHistorialPagos = true;
      if (convertirHistorico || inscripcion.isModified("usaHistorialPagos") ||
          inscripcion.isModified("montoPagoHistoricoSnapshot") ||
          inscripcion.isModified("fechaPagoHistoricoSnapshot")) {
        await inscripcion.save({ session });
      }

      const pago = new PagoExperience({
        inscripcionId: inscripcion._id,
        idCursoVerano: inscripcion.idCursoVerano,
        idAlumno: inscripcion.idAlumno,
        nombreAlumno: inscripcion.nombreAlumno,
        montoPago: monto,
        fechaPago: fecha,
        metodoPago: metodoNormalizado,
        referencia: referenciaNormalizada,
        notas: notasNormalizadas,
        ...(idempotencyKey ? { idempotencyScope, idempotencyKey, requestFingerprint } : {}),
      });
      await pago.save({ session });
      resultado = { pago: pago.toObject(), replayed: false };
    });

    if (resultado?.replayed) {
      return res.status(200).json({
        message: "La solicitud ya había sido procesada; se devuelve el movimiento original.",
        pago: resultado.pago,
        replayed: true,
      });
    }
    return res.status(201).json(resultado.pago);
  } catch (error) {
    if (error?.code === 11000 && idempotencyKey) {
      const pagoExistente = await PagoExperience.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (pagoExistente) {
        if (pagoExistente.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({
            error: "La clave de esta solicitud ya se utilizó con datos diferentes.",
            code: "IDEMPOTENCY_KEY_REUSED",
          });
        }
        return res.status(200).json({
          message: "La solicitud ya había sido procesada; se devuelve el movimiento original.",
          pago: pagoExistente,
          replayed: true,
        });
      }
    }
    if (error?.code === "POSSIBLE_DUPLICATE") {
      return res.status(409).json({
        error: error.message,
        code: error.code,
        possibleDuplicate: error.possibleDuplicate,
      });
    }
    console.error("❌ POST pago Experience:", error);
    return res.status(error.status || 500).json({ error: error.message });
  } finally {
    if (session) await session.endSession();
  }
});

router.put("/inscripciones/:inscripcionId/pagos/:pagoId", async (req, res) => {
  try {
    const { inscripcionId, pagoId } = req.params;
    const pago = await PagoExperience.findOne({ _id: pagoId, inscripcionId, activo: { $ne: false } });
    if (!pago) return res.status(404).json({ error: "Movimiento de pago no encontrado" });
    const datosAnteriores = {
      montoPago: pago.montoPago,
      fechaPago: pago.fechaPago,
      metodoPago: pago.metodoPago,
      referencia: pago.referencia,
      notas: pago.notas,
    };
    if (req.body.montoPago !== undefined) {
      const monto = Number(req.body.montoPago);
      if (!Number.isFinite(monto) || monto <= 0) return res.status(400).json({ error: "El importe debe ser mayor que cero" });
      pago.montoPago = monto;
    }
    if (req.body.fechaPago !== undefined) {
      const fecha = parseFechaCalendario(req.body.fechaPago);
      if (!fecha) return res.status(400).json({ error: "Fecha efectiva inválida" });
      pago.fechaPago = fecha;
    }
    for (const campo of ["metodoPago", "referencia", "notas"]) {
      if (req.body[campo] !== undefined) pago[campo] = String(req.body[campo] || "").trim();
    }
    pago.historialCambios.push({ accion: "edicion", datosAnteriores, datosNuevos: { montoPago: pago.montoPago, fechaPago: pago.fechaPago, metodoPago: pago.metodoPago, referencia: pago.referencia, notas: pago.notas } });
    await pago.save();
    res.json(pago);
  } catch (error) {
    console.error("❌ PUT pago Experience:", error);
    res.status(500).json({ error: error.message });
  }
});

router.delete("/inscripciones/:inscripcionId/pagos/:pagoId", async (req, res) => {
  try {
    const { inscripcionId, pagoId } = req.params;
    const pago = await PagoExperience.findOne({ _id: pagoId, inscripcionId, activo: { $ne: false } });
    if (!pago) return res.status(404).json({ error: "Movimiento de pago no encontrado" });
    pago.historialCambios.push({ accion: "anulacion", datosAnteriores: { activo: pago.activo, montoPago: pago.montoPago, fechaPago: pago.fechaPago }, datosNuevos: { activo: false }, motivo: String(req.body?.motivo || "Anulado desde GōkuLab Experiences") });
    pago.activo = false;
    pago.eliminadoEn = new Date();
    pago.motivoEliminacion = String(req.body?.motivo || "Anulado desde GōkuLab Experiences");
    await pago.save();
    res.json({ ok: true, mensaje: "Movimiento anulado; se conserva en el historial de auditoría" });
  } catch (error) {
    console.error("❌ DELETE pago Experience:", error);
    res.status(500).json({ error: error.message });
  }
});

router.delete("/inscripciones/:inscripcionId", async (req, res) => {
  try {
    const { inscripcionId } = req.params;
    const inscripcion = await InscripcionVerano.findById(inscripcionId);
    if (!inscripcion) {
      return res.status(404).json({ error: "Inscripción no encontrada" });
    }

    const tieneMovimientos = await PagoExperience.exists({ inscripcionId: inscripcion._id });
    const conservaCobroHistorico =
      inscripcion.usaHistorialPagos === true ||
      Number(inscripcion.montoPagoHistoricoSnapshot || 0) > 0 ||
      Boolean(inscripcion.fechaPagoHistoricoSnapshot) ||
      (!inscripcion.usaHistorialPagos &&
        (Number(inscripcion.montoPago || 0) > 0 || Boolean(inscripcion.fechaPago)));

    if (tieneMovimientos || conservaCobroHistorico) {
      return res.status(409).json({
        error: "No se puede eliminar una inscripción que conserva pagos actuales o históricos. El registro debe permanecer para proteger la auditoría contable.",
      });
    }

    await InscripcionVerano.deleteOne({ _id: inscripcion._id });
    res.json({ ok: true, mensaje: "Inscripción eliminada" });
  } catch (error) {
    console.error("❌ DELETE /cursosVerano/inscripciones/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// RENTABILIDAD
// ============================================================

router.get("/:id/rentabilidad", async (req, res) => {
  try {
    const { id } = req.params;
    
    const curso = await CursoVerano.findOne({ idCursoVerano: id });
    if (!curso) {
      return res.status(404).json({ error: "Curso no encontrado" });
    }

    const profesores = await Profesor.find().lean();
    const profesoresMap = new Map();
    profesores.forEach(p => {
      profesoresMap.set(p.idProfesor, p.nombre || p.idProfesor);
    });

    const asignaciones = await AsignacionProfesorVerano.find({ idCursoVerano: id });
    const inscripciones = await InscripcionVerano.find({ idCursoVerano: id }).lean();
    const idsInscripciones = inscripciones.map((ins) => ins._id);
    const pagosExperience = idsInscripciones.length
      ? await PagoExperience.find({ inscripcionId: { $in: idsInscripciones } }).lean()
      : [];
    const pagosPorInscripcion = new Map();
    for (const pago of pagosExperience) {
      const key = String(pago.inscripcionId);
      pagosPorInscripcion.set(key, (pagosPorInscripcion.get(key) || 0) + (pago.activo === false ? 0 : (pago.montoPago || 0)));
    }

    // Esta vista es operativa: la nómina real se registra exclusivamente en Pago Profesores.
    // No estimamos costos a partir de la asignación para evitar presentarlos como egresos contables.
    const ingresos = inscripciones.reduce(
      (sum, ins) => sum + resolverTotalPagadoExperience(ins, pagosPorInscripcion),
      0
    );
    const resumenAsignaciones = asignaciones.map(asig => {
      const dias = Array.isArray(asig.dias) ? asig.dias : [];
      return {
        profesor: asig.nombreProfesor || profesoresMap.get(asig.idProfesor) || asig.idProfesor || 'Sin nombre',
        dias,
        horasPorDia: asig.horasPorDia,
        semanas: asig.semanas,
        horasProgramadas: dias.length * (asig.horasPorDia || 0) * (asig.semanas || 1),
      };
    });

    res.json({
      idCursoVerano: id,
      nombre: curso.nombre,
      ingresos,
      costos: null,
      utilidad: null,
      alumnosInscritos: inscripciones.length,
      profesoresAsignados: asignaciones.length,
      detalle: {
        inscripciones: inscripciones.map(ins => ({
          id: ins._id,
          alumno: ins.nombreAlumno || ins.idAlumno || 'Sin nombre',
          monto: resolverTotalPagadoExperience(ins, pagosPorInscripcion),
          historialPagosIncompleto: ins.usaHistorialPagos === true && !pagosPorInscripcion.has(String(ins._id)),
          semanas: ins.semanasPagadas,
          fechaInicio: ins.fechaInicio,
          fechaFin: ins.fechaFin
        })),
        asignaciones: resumenAsignaciones
      }
    });
  } catch (error) {
    console.error("❌ GET /cursosVerano/:id/rentabilidad:", error);
    res.status(500).json({ error: error.message });
  }
});
export default router;