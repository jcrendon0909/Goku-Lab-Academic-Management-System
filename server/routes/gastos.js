import express from "express";
import { createHash } from "node:crypto";
import { requireRole } from "../middleware/auth.js";
import Gasto from "../models/Gasto.js";
import { MESES_LABEL, mesAnioDesdeFecha } from "../utils/periodos.js";
import { parseFechaCalendario, rangoMesCalendario, fechaHoyCalendarioMexico } from "../utils/fechasCalendario.js";

const router = express.Router();

// Datos financieros y operaciones administrativas: acceso exclusivo de administradores.
router.use(requireRole("admin"));

// ============================================================
// GET /gastos — Lista con filtros (excluye eliminados por defecto)
// ============================================================
router.get("/", async (req, res) => {
  try {
    const { mes, anio, categoria, incluirEliminados } = req.query;
    const filtro = {};

    // Por defecto solo activos (soft-delete)
    if (incluirEliminados !== "true") {
      filtro.activo = { $ne: false };
    }

    // Para periodos completos, fecha es la fuente contable de verdad.
    // mes/anio son campos legacy que pueden estar desincronizados.
    if (mes && anio) {
      const mesIndex = MESES_LABEL.indexOf(String(mes));
      const anioNum = Number.parseInt(anio, 10);
      if (mesIndex < 0 || !Number.isInteger(anioNum)) {
        return res.status(400).json({ error: "Mes o año inválido" });
      }
      const rango = rangoMesCalendario(anioNum, mesIndex + 1);
      filtro.fecha = { $gte: rango.inicio, $lt: rango.fin };
    } else {
      if (mes) filtro.mes = mes;
      if (anio) filtro.anio = Number.parseInt(anio, 10);
    }

    if (categoria) filtro.categoria = categoria;

    const gastos = await Gasto.find(filtro).sort({ fecha: -1 });
    res.json(gastos);
  } catch (error) {
    console.error("Error GET /gastos:", error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// POST /gastos — Crear (mes/anio se derivan de fecha)
// ============================================================
router.post("/", async (req, res) => {
  let idempotencyScope = "";
  let idempotencyKey = "";
  let requestFingerprint = "";
  try {
    const { fecha, categoria, concepto, monto, comprobante, observaciones } = req.body || {};
    idempotencyKey = String(req.get("Idempotency-Key") || req.body?.idempotencyKey || "").trim();
    if (idempotencyKey && !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) return res.status(400).json({ error: "La clave Idempotency-Key no tiene un formato válido." });
    const fechaObj = parseFechaCalendario(fecha || fechaHoyCalendarioMexico()); const montoNumero = Number(monto);
    if (!fechaObj || isNaN(fechaObj.getTime())) return res.status(400).json({ error: "Fecha inválida" });
    if (!categoria || typeof concepto !== "string" || !concepto.trim() || monto === undefined || !Number.isFinite(montoNumero) || montoNumero < 0) return res.status(400).json({ error: "Categoría, concepto y monto válido son obligatorios." });
    const derivado = mesAnioDesdeFecha(fechaObj);
    const datos = { categoria, concepto: concepto.trim(), monto: montoNumero, fecha: fechaObj.toISOString(), comprobante: String(comprobante || ""), observaciones: String(observaciones || "") };
    requestFingerprint = createHash("sha256").update(JSON.stringify(datos)).digest("hex");
    idempotencyScope = idempotencyKey ? `${String(req.user?.id || req.user?.usuario || "admin")}:POST:/gastos` : "";
    if (idempotencyKey) {
      const existente = await Gasto.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (existente) {
        if (existente.requestFingerprint !== requestFingerprint) return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        return res.status(200).json({ ...existente, replayed: true });
      }
    }
    const nuevoGasto = new Gasto({ ...datos, fecha: fechaObj, mes: derivado.mes, anio: derivado.anio, activo: true, creadoPor: req.user?.usuario || "admin", ...(idempotencyKey ? { idempotencyScope, idempotencyKey, requestFingerprint } : {}) });
    await nuevoGasto.save();
    return res.status(201).json({ ...nuevoGasto.toObject(), replayed: false });
  } catch (error) {
    if (error?.code === 11000 && idempotencyKey) {
      const existente = await Gasto.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (existente) {
        if (existente.requestFingerprint !== requestFingerprint) return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        return res.status(200).json({ gasto: existente, replayed: true });
      }
    }
    console.error("Error POST /gastos:", error); return res.status(400).json({ error: error.message });
  }
});

// ============================================================
// PUT /gastos/:id — Actualizar (mes/anio se re-derivan si cambia fecha)
// ============================================================
router.put("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { fecha, categoria, concepto, monto, comprobante, observaciones } = req.body || {};
    const update = {};

    if (categoria !== undefined) update.categoria = categoria;
    if (concepto !== undefined) {
      if (typeof concepto !== "string" || !concepto.trim()) {
        return res.status(400).json({ error: "El concepto no puede estar vacío." });
      }
      update.concepto = concepto.trim();
    }
    if (monto !== undefined) {
      const montoNumero = Number(monto);
      if (!Number.isFinite(montoNumero) || montoNumero < 0) {
        return res.status(400).json({ error: "El monto debe ser un número válido y no negativo." });
      }
      update.monto = montoNumero;
    }
    if (comprobante !== undefined) update.comprobante = String(comprobante || "");
    if (observaciones !== undefined) update.observaciones = String(observaciones || "");
    if (fecha !== undefined) {
      const fechaObj = parseFechaCalendario(fecha);
      if (!fechaObj || isNaN(fechaObj.getTime())) {
        return res.status(400).json({ error: "Fecha inválida" });
      }
      const derivado = mesAnioDesdeFecha(fechaObj);
      update.fecha = fechaObj;
      update.mes = derivado.mes;
      update.anio = derivado.anio;
    }
    if (Object.keys(update).length === 0) {
      return res.status(400).json({ error: "No se recibieron campos editables." });
    }

    const gastoActualizado = await Gasto.findByIdAndUpdate(id, update, {
      new: true,
      runValidators: true,
    });
    if (!gastoActualizado) {
      return res.status(404).json({ error: "Gasto no encontrado" });
    }
    res.json(gastoActualizado);
  } catch (error) {
    console.error("Error PUT /gastos/:id:", error);
    res.status(400).json({ error: error.message });
  }
});

// ============================================================
// DELETE /gastos/:id — Soft delete (nunca borrado físico)
// ============================================================
router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const gastoEliminado = await Gasto.findByIdAndUpdate(
      id,
      {
        activo: false,
        eliminadoPor: req.user?.usuario || "admin",
        fechaEliminacion: new Date(),
      },
      { new: true }
    );
    if (!gastoEliminado) {
      return res.status(404).json({ error: "Gasto no encontrado" });
    }
    res.json({ ok: true, gasto: gastoEliminado });
  } catch (error) {
    console.error("Error DELETE /gastos/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// PATCH /gastos/:id/restaurar — Revertir soft delete
// ============================================================
router.patch("/:id/restaurar", async (req, res) => {
  try {
    const { id } = req.params;
    const gasto = await Gasto.findByIdAndUpdate(
      id,
      { activo: true, eliminadoPor: null, fechaEliminacion: null },
      { new: true }
    );
    if (!gasto) {
      return res.status(404).json({ error: "Gasto no encontrado" });
    }
    res.json(gasto);
  } catch (error) {
    console.error("Error PATCH /gastos/:id/restaurar:", error);
    res.status(500).json({ error: error.message });
  }
});

export default router;
