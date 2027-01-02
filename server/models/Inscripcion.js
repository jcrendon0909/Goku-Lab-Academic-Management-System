import mongoose from "mongoose";
import { fechaHoyCalendarioMexicoDate } from "../utils/fechasCalendario.js";

const inscripcionSchema = new mongoose.Schema(
  {
    idempotencyScope: { type: String, default: undefined },
    idempotencyKey: { type: String, default: undefined },
    requestFingerprint: { type: String, default: undefined },
    idAlumno: { type: String, required: true, index: true },
    nombreAlumno: { type: String, required: true },
    grupoId: { type: String, required: true, index: true },
    modalidad: { type: String, default: "Presencial" },
    montoMensualidad: { type: Number, required: true },
    diaPago: { type: Number, required: true, min: 1, max: 31 },
    fechaInicioPago: { type: Date, required: true },
    comentarios: { type: String, default: "" },
    correcto: { type: Boolean, default: false },
    fechaInscripcion: { type: Date, default: fechaHoyCalendarioMexicoDate },
    estatus: {
      type: String,
      enum: ["Activa", "Inactiva", "Baja", "Finalizada"],
      default: "Activa",
    },
    fechaFin: { type: Date, default: null },
    fechaBaja: { type: Date },
    motivoBaja: { type: String },
    historialModificaciones: {
      type: [
        {
          fecha: { type: Date, default: Date.now },
          usuario: { type: String, default: "admin" },
          cambios: { type: mongoose.Schema.Types.Mixed, default: {} },
        },
      ],
      default: [],
    },
  },
  {
    timestamps: true,
    collection: "inscripciones",
    versionKey: false,
  }
);

inscripcionSchema.index({ idAlumno: 1, grupoId: 1 }, { unique: true });
inscripcionSchema.index({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: "uniq_inscripcion_idempotency_scope_key" });

export default mongoose.model("Inscripcion", inscripcionSchema);