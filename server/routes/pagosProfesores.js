import express from 'express';
import mongoose from 'mongoose';
import { createHash } from 'node:crypto';
import { requireRole } from '../middleware/auth.js';
import PagoProfesor from '../models/PagoProfesor.js';
import Profesor from '../models/Profesor.js';
import { parseFechaCalendario as parseDiaCalendario, fechaHoyCalendarioMexico } from '../utils/fechasCalendario.js';

const router = express.Router();

// Datos financieros y operaciones administrativas: acceso exclusivo de administradores.
router.use(requireRole("admin"));

// ============================================================
// HELPERS DE FECHA (evitan corrimiento de timezone)
// ============================================================

/** Los pagos a profesores son fechas civiles; no dependen del huso del servidor. */
function parseFechaCalendario(fechaInput) {
  return parseDiaCalendario(fechaInput || fechaHoyCalendarioMexico());
}

/**
 * Devuelve { inicio, fin } del día en UTC a partir de "YYYY-MM-DD".
 * Se usa para filtros: incluye TODO el día, no solo desde medianoche UTC.
 */
function rangoDiaUTC(fechaInput) {
  const fechaStr = String(fechaInput).split('T')[0];
  return {
    inicio: new Date(fechaStr + 'T00:00:00.000Z'),
    fin: new Date(fechaStr + 'T23:59:59.999Z'),
  };
}

// GET / - Obtener todos los pagos (con filtros opcionales)
router.get('/', async (req, res) => {
  try {
    const { idProfesor, desde, hasta } = req.query;
    const filtro = {};
    if (idProfesor) filtro.idProfesor = idProfesor;
    if (desde || hasta) {
      filtro.fecha = {};
      if (desde) filtro.fecha.$gte = rangoDiaUTC(desde).inicio;
      if (hasta) filtro.fecha.$lte = rangoDiaUTC(hasta).fin;
    }
    const pagos = await PagoProfesor.find(filtro).sort({ fecha: -1 }).lean();
    res.json(pagos);
  } catch (error) {
    console.error('❌ GET /pagos-profesores:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST / - Crear un pago (con cálculo automático)
router.post('/', async (req, res) => {
  let session;
  let idempotencyKey = "";
  let idempotencyScope = "";
  let requestFingerprint = "";
  try {
    const { idProfesor, fecha, horasTrabajadas, metodoPago, observaciones, confirmarPosibleDuplicado } = req.body || {};
    idempotencyKey = String(req.get("Idempotency-Key") || req.body?.idempotencyKey || "").trim();
    if (idempotencyKey && !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
      return res.status(400).json({ error: "La clave Idempotency-Key no tiene un formato válido." });
    }
    if (confirmarPosibleDuplicado !== undefined && typeof confirmarPosibleDuplicado !== "boolean") {
      return res.status(400).json({ error: "La confirmación de posible duplicado debe ser verdadera o falsa." });
    }
    if (!idProfesor || typeof idProfesor !== "string") {
      return res.status(400).json({ error: "Selecciona un profesor válido." });
    }

    const horas = Number(horasTrabajadas ?? 0);
    if (!Number.isFinite(horas) || horas < 0) {
      return res.status(400).json({ error: 'Las horas/semanas registradas deben ser un número válido y no negativo.' });
    }
    const fechaPago = parseFechaCalendario(fecha || fechaHoyCalendarioMexico());
    if (!fechaPago || Number.isNaN(fechaPago.getTime())) {
      return res.status(400).json({ error: 'La fecha del pago no es válida.' });
    }

    const metodoNormalizado = String(metodoPago || "Efectivo").trim() || "Efectivo";
    const observacionesNormalizadas = String(observaciones || "").trim();
    idempotencyScope = idempotencyKey
      ? `${String(req.user?.usuario || "admin")}:POST:/pagos-profesores`
      : "";
    requestFingerprint = createHash("sha256")
      .update(JSON.stringify({
        idProfesor: String(idProfesor),
        fecha: fechaPago.toISOString(),
        horasTrabajadas: horas,
        metodoPago: metodoNormalizado,
        observaciones: observacionesNormalizadas,
      }))
      .digest("hex");

    const pagoExistente = idempotencyKey
      ? await PagoProfesor.findOne({ idempotencyScope, idempotencyKey }).lean()
      : null;
    if (pagoExistente) {
      if (pagoExistente.requestFingerprint !== requestFingerprint) {
        return res.status(409).json({
          error: "La clave de esta solicitud ya se utilizó con datos diferentes.",
          code: "IDEMPOTENCY_KEY_REUSED",
        });
      }
      return res.status(200).json({
        message: "La solicitud ya había sido procesada; se devuelve el pago original.",
        pago: pagoExistente,
        replayed: true,
      });
    }

    session = await mongoose.startSession();
    let resultado;
    await session.withTransaction(async () => {
      // Serializa las altas por profesor, incluso desde sesiones distintas.
      const bloqueo = await Profesor.updateOne(
        { idProfesor },
        { $inc: { pagoProfesorLockVersion: 1 } },
        { session, timestamps: false }
      );
      if (!bloqueo.matchedCount) {
        const error = new Error("Profesor no encontrado");
        error.status = 404;
        throw error;
      }

      const profesor = await Profesor.findOne({ idProfesor }).session(session).lean();
      if (!profesor) {
        const error = new Error("Profesor no encontrado");
        error.status = 404;
        throw error;
      }

      const pagoConMismaClave = idempotencyKey
        ? await PagoProfesor.findOne({ idempotencyScope, idempotencyKey }).session(session).lean()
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

      const tipoPago = profesor.tipoPago || "fijo_mensual";
      let montoCalculado = 0;
      if (tipoPago === "por_hora") {
        montoCalculado = horas * (Number(profesor.salarioPorHora) || 0);
      } else {
        const salarioMensual = Number(profesor.salarioMensual) || 0;
        montoCalculado = (salarioMensual / 4) * (horas || 1);
      }
      if (!Number.isFinite(montoCalculado) || montoCalculado < 0) {
        const error = new Error("No se pudo calcular un monto de pago válido.");
        error.status = 400;
        throw error;
      }

      const fechaLimiteDuplicado = new Date(Date.now() - 120 * 1000);
      const pagoSimilar = await PagoProfesor.findOne({
        idProfesor,
        activo: { $ne: false },
        fecha: fechaPago,
        horasTrabajadas: horas,
        montoCalculado,
        metodoPago: metodoNormalizado,
        observaciones: observacionesNormalizadas,
        createdAt: { $gte: fechaLimiteDuplicado },
      }).sort({ createdAt: -1 }).session(session).lean();

      if (pagoSimilar && confirmarPosibleDuplicado !== true) {
        const error = new Error("Ya existe un pago muy similar para este profesor registrado recientemente.");
        error.status = 409;
        error.code = "POSSIBLE_DUPLICATE";
        error.possibleDuplicate = {
          pagoId: String(pagoSimilar._id),
          montoCalculado: pagoSimilar.montoCalculado,
          fecha: pagoSimilar.fecha,
          metodoPago: pagoSimilar.metodoPago,
          observaciones: pagoSimilar.observaciones,
          createdAt: pagoSimilar.createdAt,
        };
        throw error;
      }

      const nuevoPago = new PagoProfesor({
        idProfesor,
        nombreProfesor: profesor.nombre,
        tipoPago,
        salarioPorHora: profesor.salarioPorHora || 0,
        salarioMensual: profesor.salarioMensual || 0,
        fecha: fechaPago,
        horasTrabajadas: horas,
        montoCalculado,
        metodoPago: metodoNormalizado,
        observaciones: observacionesNormalizadas,
        creadoPor: req.user?.usuario || "admin",
        ...(idempotencyKey ? { idempotencyScope, idempotencyKey, requestFingerprint } : {}),
      });
      await nuevoPago.save({ session });
      resultado = { pago: nuevoPago.toObject(), replayed: false };
    });

    if (resultado?.replayed) {
      return res.status(200).json({
        message: "La solicitud ya había sido procesada; se devuelve el pago original.",
        pago: resultado.pago,
        replayed: true,
      });
    }
    return res.status(201).json(resultado.pago);
  } catch (error) {
    if (error?.code === 11000 && idempotencyKey) {
      const pagoExistente = await PagoProfesor.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (pagoExistente) {
        if (pagoExistente.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({
            error: "La clave de esta solicitud ya se utilizó con datos diferentes.",
            code: "IDEMPOTENCY_KEY_REUSED",
          });
        }
        return res.status(200).json({
          message: "La solicitud ya había sido procesada; se devuelve el pago original.",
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
    console.error('❌ POST /pagos-profesores:', error);
    return res.status(error.status || 500).json({ error: error.message });
  } finally {
    if (session) await session.endSession();
  }
});

// PATCH /:id - Editar pago (recalcula si cambian horas o datos)
router.patch('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { fecha, horasTrabajadas, metodoPago, observaciones } = req.body;

    const pago = await PagoProfesor.findById(id);
    if (!pago) {
      return res.status(404).json({ error: 'Pago no encontrado' });
    }

    let montoCalculado = pago.montoCalculado;
    if (horasTrabajadas !== undefined) {
      const horas = Number(horasTrabajadas);
      if (!Number.isFinite(horas) || horas < 0) {
        return res.status(400).json({ error: 'Las horas/semanas registradas deben ser un número válido y no negativo.' });
      }
      if (pago.tipoPago === 'por_hora') {
        montoCalculado = horas * (pago.salarioPorHora || 0);
      } else {
        const semanas = horas || 1;
        montoCalculado = (pago.salarioMensual / 4) * semanas;
      }
      if (!Number.isFinite(montoCalculado) || montoCalculado < 0) {
        return res.status(400).json({ error: 'No se pudo calcular un monto de pago válido.' });
      }
      pago.horasTrabajadas = horas;
    }

    if (fecha !== undefined) {
      const fechaPago = parseFechaCalendario(fecha);
      if (!fechaPago || Number.isNaN(fechaPago.getTime())) {
        return res.status(400).json({ error: 'La fecha del pago no es válida.' });
      }
      pago.fecha = fechaPago;
    }
    pago.montoCalculado = montoCalculado;
    if (metodoPago) pago.metodoPago = metodoPago;
    if (observaciones !== undefined) pago.observaciones = observaciones;
    pago.updatedAt = new Date();

    await pago.save();
    res.json(pago);
  } catch (error) {
    console.error('❌ PATCH /pagos-profesores/:id:', error);
    res.status(500).json({ error: error.message });
  }
});

// DELETE /:id - Eliminar pago (soft delete)
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const pago = await PagoProfesor.findByIdAndUpdate(
      id,
      { activo: false, updatedAt: new Date() },
      { new: true }
    );
    if (!pago) {
      return res.status(404).json({ error: 'Pago no encontrado' });
    }
    res.json({ ok: true, mensaje: 'Pago eliminado' });
  } catch (error) {
    console.error('❌ DELETE /pagos-profesores/:id:', error);
    res.status(500).json({ error: error.message });
  }
});

export default router;