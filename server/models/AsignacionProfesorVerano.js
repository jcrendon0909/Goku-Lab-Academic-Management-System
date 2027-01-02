import mongoose from "mongoose";

const asignacionProfesorVeranoSchema = new mongoose.Schema({
  idempotencyScope: { type: String, default: undefined },
  idempotencyKey: { type: String, default: undefined },
  requestFingerprint: { type: String, default: undefined },
  idCursoVerano: { type: String, required: true, index: true },
  idProfesor: { type: String, required: true },
  dias: { type: [Number], required: true, default: [] },
  horasPorDia: { type: Number, required: true, default: 0 },
  costoHora: { type: Number, required: true, default: 0 },
  semanas: { type: Number, required: true, default: 1 },
}, { timestamps: true });

asignacionProfesorVeranoSchema.index({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: 'uniq_asignacionverano_idempotency_scope_key' });

// Índice único para evitar duplicados por curso + profesor
asignacionProfesorVeranoSchema.index(
  { idCursoVerano: 1, idProfesor: 1 },
  { unique: true }
);

export default mongoose.model('AsignacionProfesorVerano', asignacionProfesorVeranoSchema);