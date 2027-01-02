import mongoose from "mongoose";
import { fechaHoyCalendarioMexicoDate } from "../utils/fechasCalendario.js";

const grupoSchema = new mongoose.Schema({
  idempotencyScope: { type: String, default: undefined },
  idempotencyKey: { type: String, default: undefined },
  requestFingerprint: { type: String, default: undefined },
  IdGrupo: { type: String, required: true, unique: true, index: true },
  idCurso: { type: String, required: true, index: true },
  nombreCurso: { type: String, required: true },
  diaClase: { type: String, required: true },
  horaClase: { type: String, required: true },
  duracionClase: { type: String, default: "1:30 hr" },
  idProfesor: { type: String, index: true },
  nombreProfesor: { type: String, default: "" },
  historialProfesores: {
    type: [{
      idProfesor: { type: String, default: "" },
      nombreProfesor: { type: String, default: "" },
      fechaInicio: { type: Date, required: true },
      fechaFin: { type: Date, default: null },
      fechaInicioInferida: { type: Boolean, default: false },
      fechaRegistro: { type: Date, default: Date.now },
      registradoPor: { type: String, default: "admin" },
    }],
    default: [],
  },
  // ===== CAMPOS NUEVOS =====
  precioMensualidad: { type: Number, default: 0 },
  fechaInicio: { type: Date, default: null },
  fechaFin: { type: Date, default: null },
  salon: { type: String, default: "" },
  // ===== CAMPOS EXISTENTES =====
  comentario: { type: String, default: "" },
  CapacidadMaxima: { type: Number, default: 8 },
  Estatus: { type: String, enum: ["Activo", "Inactivo"], default: "Activo" },
  fechaCreacion: { type: Date, default: fechaHoyCalendarioMexicoDate },
}, { timestamps: true });

grupoSchema.index({ IdGrupo: 1, idProfesor: 1 });
grupoSchema.index({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: "uniq_grupo_idempotency_scope_key" });

export default mongoose.model("Grupo", grupoSchema);