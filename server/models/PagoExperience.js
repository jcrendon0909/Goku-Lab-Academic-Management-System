import mongoose from "mongoose";
import { parseFechaCalendario } from "../utils/fechasCalendario.js";

const pagoExperienceSchema = new mongoose.Schema({
  inscripcionId: { type: mongoose.Schema.Types.ObjectId, ref: "InscripcionVerano", required: true, index: true },
  idempotencyScope: { type: String, default: undefined },
  idempotencyKey: { type: String, default: undefined },
  requestFingerprint: { type: String, default: undefined },
  idCursoVerano: { type: String, required: true, index: true },
  idAlumno: { type: String, required: true, index: true },
  nombreAlumno: { type: String, required: true },
  montoPago: { type: Number, required: true, min: 0.01 },
  fechaPago: { type: Date, required: true, index: true, set: parseFechaCalendario },
  metodoPago: { type: String, default: "Efectivo", trim: true },
  referencia: { type: String, default: "", trim: true },
  notas: { type: String, default: "" },
  activo: { type: Boolean, default: true, index: true },
  eliminadoEn: { type: Date, default: null },
  motivoEliminacion: { type: String, default: "" },
  historialCambios: [{
    accion: { type: String, required: true },
    fecha: { type: Date, default: Date.now },
    datosAnteriores: { type: mongoose.Schema.Types.Mixed },
    datosNuevos: { type: mongoose.Schema.Types.Mixed },
    motivo: { type: String, default: "" },
  }],
}, { timestamps: true, collection: "pagoexperiences" });

pagoExperienceSchema.index(
  { idempotencyScope: 1, idempotencyKey: 1 },
  { unique: true, sparse: true, name: "uniq_pagoexperience_idempotency_scope_key" }
);
pagoExperienceSchema.index({ idCursoVerano: 1, fechaPago: 1, activo: 1 });
export default mongoose.model("PagoExperience", pagoExperienceSchema, "pagoexperiences");
