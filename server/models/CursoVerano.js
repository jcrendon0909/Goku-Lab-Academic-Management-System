import mongoose from "mongoose";

const cursoVeranoSchema = new mongoose.Schema({
  idempotencyScope: { type: String, default: undefined },
  idempotencyKey: { type: String, default: undefined },
  requestFingerprint: { type: String, default: undefined },
  idCursoVerano: { type: String, required: true, unique: true },
  nombre: { type: String, required: true },
  modalidad: { type: String, enum: ['verano', 'preverano', 'especial'], default: 'verano' },
  año: { type: Number, required: true },
  fechaInicio: { type: Date, required: true },
  fechaFin: { type: Date, required: true },
  descripcion: { type: String, default: "" },
  estatus: { type: String, enum: ['activo', 'finalizado', 'cancelado'], default: 'activo' },
  profesorPrincipal: { type: String, default: "" },
}, { timestamps: true });

cursoVeranoSchema.index({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: 'uniq_cursoverano_idempotency_scope_key' });

export default mongoose.model('CursoVerano', cursoVeranoSchema);