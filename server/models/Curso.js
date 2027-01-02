import mongoose from "mongoose";

const cursoSchema = new mongoose.Schema({
  idempotencyScope: { type: String, default: undefined },
  idempotencyKey: { type: String, default: undefined },
  requestFingerprint: { type: String, default: undefined },
  idCurso: { type: String, required: true, unique: true, index: true },
  nombreCurso: { type: String, required: true },
  // ===== CAMPOS NUEVOS =====
  precioMensualidad: { type: Number, default: 0, min: 0 },
  duracionMeses: { type: Number, default: 1 },
  nivel: { type: String, enum: ['Básico', 'Intermedio', 'Avanzado'], default: 'Básico' },
  categoria: { type: String, default: '' },
  estatus: { type: String, enum: ["Activo", "Inactivo"], default: "Activo" },
}, { timestamps: true });

cursoSchema.index({ idCurso: 1, nombreCurso: 1 });
cursoSchema.index({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: "uniq_curso_idempotency_scope_key" });

export default mongoose.model("Curso", cursoSchema);