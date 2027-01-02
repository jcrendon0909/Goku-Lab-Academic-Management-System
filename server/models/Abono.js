import mongoose from "mongoose";
import { fechaHoyCalendarioMexicoDate } from "../utils/fechasCalendario.js";

const abonoSchema = new mongoose.Schema(
  {
    abonoId: { type: String, required: true, unique: true, index: true },
    idempotencyScope: { type: String, default: undefined },
    idempotencyKey: { type: String, default: undefined },
    requestFingerprint: { type: String, default: undefined },
    pagoId: { type: String, required: true, index: true },
    idAlumno: { type: String, required: true, index: true },
    grupoId: { type: String, required: true, index: true },
    nombreAlumno: { type: String, required: true },
    montoAbono: { type: Number, required: true, min: 0 },
    metodoAbono: { type: String, default: "Efectivo" },
    fechaAbono: { type: Date, default: fechaHoyCalendarioMexicoDate },
    numeroDeabono: { type: String, default: "" },
    comprobante: { type: String, default: "" },
    notas: { type: String, default: "" },

    // ===== CAMPOS PARA DESCUENTOS Y SALDOS =====
    esDescuento: { type: Boolean, default: false },
    aplicaSaldoAFavor: { type: Boolean, default: false },
    mesesCubiertos: { type: Number, default: 1 },
    // Aplicación contable del movimiento a una o varias mensualidades.
    // Los abonos históricos sin esquemaAplicacion conservan su interpretación original.
    esquemaAplicacion: { type: String, enum: ["periodos"], default: undefined },
    aplicaciones: {
      type: [{
        pagoId: { type: String, required: true },
        montoAplicado: { type: Number, required: true, min: 0 },
        // Descuento fijado para este periodo por el movimiento que lo cubre.
        descuentoPorcentaje: { type: Number, default: 0, min: 0, max: 100 },
      }],
      default: undefined,
    },
    saldoNoAplicado: { type: Number, default: 0, min: 0 },
    // Operaciones posteriores de aplicación del crédito; no son nuevos ingresos.
    operacionesCredito: {
      type: [{
        idempotencyScope: { type: String, required: true },
        idempotencyKey: { type: String, required: true },
        requestFingerprint: { type: String, required: true },
        fecha: { type: Date, default: Date.now },
        usuario: { type: String, default: "admin" },
        aplicaciones: [{
          pagoId: { type: String, required: true },
          montoAplicado: { type: Number, required: true, min: 0 },
          descuentoPorcentaje: { type: Number, default: 0, min: 0, max: 100 },
        }],
        montoAplicado: { type: Number, required: true, min: 0 },
        saldoAnterior: { type: Number, required: true, min: 0 },
        saldoNuevo: { type: Number, required: true, min: 0 },
      }],
      default: [],
    },
    descuentoPorcentaje: { type: Number, default: 0, min: 0, max: 100 },
    activo: { type: Boolean, default: true, index: true },
    fechaAnulacion: { type: Date, default: null },
    usuarioAnulacion: { type: String, default: "" },
    motivoAnulacion: { type: String, default: "" },
    historialModificaciones: {
      type: [{
        fecha: { type: Date, default: Date.now },
        usuario: { type: String, default: "admin" },
        cambios: { type: mongoose.Schema.Types.Mixed, default: {} },
      }],
      default: [],
    },
  },
  {
    collection: "abonos",
    versionKey: false,
    timestamps: true,
  }
);

// Índices compuestos y deduplicación durable de solicitudes POST.
abonoSchema.index({ idAlumno: 1, grupoId: 1 });
abonoSchema.index(
  { idempotencyScope: 1, idempotencyKey: 1 },
  { unique: true, sparse: true, name: "uniq_abono_idempotency_scope_key" }
);

export default mongoose.model("Abono", abonoSchema, "abonos");