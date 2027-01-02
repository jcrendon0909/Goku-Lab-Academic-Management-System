import mongoose from "mongoose";

const profesorSchema = new mongoose.Schema({
  idempotencyScope: { type: String, default: undefined },
  idempotencyKey: { type: String, default: undefined },
  requestFingerprint: { type: String, default: undefined },
  idProfesor: { type: String, required: true, unique: true },
  nombre: { type: String, required: true },
  telefono: { type: String, default: "" },
  email: { type: String, default: "" },
  fechaNacimiento: { type: Date, default: null },
  tipoPago: { type: String, enum: ['por_hora', 'fijo_mensual'], default: 'fijo_mensual' },
  salarioPorHora: { type: Number, default: 0, min: 0 },
  salarioMensual: { type: Number, default: 0, min: 0 },
  estatus: { type: String, enum: ['Activo', 'Inactivo'], default: 'Activo' },
  // Serializa altas concurrentes de pagos docentes.
  pagoProfesorLockVersion: { type: Number, default: 0 },
}, { 
  timestamps: true,
  collection: 'profesores' // 👈 FORZAR EL NOMBRE DE LA COLECCIÓN
});

profesorSchema.index({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: 'uniq_profesor_idempotency_scope_key' });

export default mongoose.model('Profesor', profesorSchema);