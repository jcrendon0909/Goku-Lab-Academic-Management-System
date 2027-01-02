import mongoose from "mongoose";

const inscripcionVeranoSchema = new mongoose.Schema({
  idempotencyScope: { type: String, default: undefined },
  idempotencyKey: { type: String, default: undefined },
  requestFingerprint: { type: String, default: undefined },
  idCursoVerano: { type: String, required: true, index: true },
  idAlumno: { type: String, required: true },
  nombreAlumno: { type: String, required: true },
  montoPago: { type: Number, required: true },
  // Fecha efectiva del cobro único legacy; se conserva al activar el libro de pagos.
  fechaPago: { type: Date, default: undefined },
  // Cuando es true, los ingresos provienen exclusivamente de PagoExperience.
  usaHistorialPagos: { type: Boolean, default: false },
  // Serializa altas concurrentes de pagos del libro Experiences por inscripción.
  pagoExperienceLockVersion: { type: Number, default: 0 },
  montoPagoHistoricoSnapshot: { type: Number, default: undefined },
  fechaPagoHistoricoSnapshot: { type: Date, default: undefined },
  // Importe total acordado opcional; sin este dato no se calcula saldo pendiente.
  montoTotal: { type: Number, min: 0, default: undefined },
  semanasPagadas: { type: Number, required: true, min: 1, max: 12 },
  fechaInicio: { type: Date, required: true },
  fechaFin: { type: Date, required: true },
  notas: { type: String, default: "" },
}, { timestamps: true });

inscripcionVeranoSchema.index({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: 'uniq_inscripcionverano_idempotency_scope_key' });

export default mongoose.model('InscripcionVerano', inscripcionVeranoSchema);