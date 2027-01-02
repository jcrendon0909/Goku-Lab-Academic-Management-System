import mongoose from "mongoose";

const usuarioSchema = new mongoose.Schema(
  {
    idempotencyScope: { type: String, default: undefined },
    idempotencyKey: { type: String, default: undefined },
    requestFingerprint: { type: String, default: undefined },
    usuario: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    nombreCompleto: { type: String, required: true },
    rol: {
      type: String,
      enum: ["admin", "profesor", "recepcion"],
      default: "profesor",
    },
    idProfesor: { type: String, default: "" }, // Vinculación con profesor
    activo: { type: Boolean, default: true, index: true },

    // ===== CAMPOS PARA RESET DE CONTRASEÑA =====
    resetPasswordToken: { type: String, default: null },
    resetPasswordExpires: { type: Date, default: null },
  },
  {
    collection: "usuarios",
    timestamps: true,
  }
);

usuarioSchema.index({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: "uniq_usuario_idempotency_scope_key" });

const Usuario = mongoose.model("Usuario", usuarioSchema);
export default Usuario;