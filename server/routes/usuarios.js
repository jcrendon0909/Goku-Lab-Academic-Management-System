import express from "express";
import { requireRole } from "../middleware/auth.js";
import Usuario from "../models/Usuario.js";
import Profesor from "../models/Profesor.js";
import bcrypt from "bcryptjs";
import crypto from "crypto";

const router = express.Router();

// Datos financieros y operaciones administrativas: acceso exclusivo de administradores.
router.use(requireRole("admin"));

// GET /api/usuarios - Obtener todos los usuarios (sin datos sensibles)
router.get("/", async (req, res) => {
  try {
    const usuarios = await Usuario.find()
      .select("-password -resetPasswordToken -resetPasswordExpires")
      .lean();
    res.json(usuarios);
  } catch (error) {
    console.error("Error GET /usuarios:", error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/usuarios - Crear un nuevo usuario (solo admin)
router.post("/", async (req, res) => {
  try {
    const { usuario, password, nombreCompleto, rol, idProfesor } = req.body;

    if (typeof usuario !== "string" || !usuario.trim() ||
        typeof password !== "string" || !password.trim() ||
        typeof nombreCompleto !== "string" || !nombreCompleto.trim()) {
      return res.status(400).json({ error: "Usuario, contraseña y nombre completo son obligatorios." });
    }
    const rolNuevo = rol || "profesor";
    if (!["admin", "profesor", "recepcion"].includes(rolNuevo)) {
      return res.status(400).json({ error: "Rol inválido." });
    }

    const usuarioExistente = await Usuario.findOne({
      usuario: usuario.toLowerCase().trim(),
    });
    if (usuarioExistente) {
      return res.status(409).json({ error: "El usuario ya existe" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const nuevoUsuario = new Usuario({
      usuario: usuario.toLowerCase().trim(),
      password: hashedPassword,
      nombreCompleto: nombreCompleto.trim(),
      rol: rolNuevo,
      idProfesor: idProfesor || "",
    });

    await nuevoUsuario.save();

    const usuarioRespuesta = nuevoUsuario.toObject();
    delete usuarioRespuesta.password;
    delete usuarioRespuesta.resetPasswordToken;
    delete usuarioRespuesta.resetPasswordExpires;

    res.status(201).json(usuarioRespuesta);
  } catch (error) {
    console.error("Error POST /usuarios:", error);
    res.status(500).json({ error: error.message });
  }
});

// PATCH /api/usuarios/:id - Actualizar usuario (rol, nombre, idProfesor)
router.patch("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { rol, nombreCompleto, idProfesor } = req.body;
    const usuarioActual = await Usuario.findById(id);
    if (!usuarioActual) return res.status(404).json({ error: "Usuario no encontrado" });

    if (rol && usuarioActual.rol === "admin" && rol !== "admin") {
      const adminsActivos = await Usuario.countDocuments({
        rol: "admin",
        activo: { $ne: false },
      });
      if (adminsActivos <= 1) {
        return res.status(409).json({ error: "No puedes cambiar el rol de la última cuenta administradora activa." });
      }
    }

    if (rol && !["admin", "profesor", "recepcion"].includes(rol)) {
      return res.status(400).json({ error: "Rol inválido." });
    }

    const update = {};
    if (rol) update.rol = rol;
    if (nombreCompleto !== undefined) {
      if (typeof nombreCompleto !== "string" || !nombreCompleto.trim()) {
        return res.status(400).json({ error: "El nombre completo no puede estar vacío." });
      }
      update.nombreCompleto = nombreCompleto.trim();
    }
    if (idProfesor !== undefined) update.idProfesor = idProfesor;

    const usuario = await Usuario.findByIdAndUpdate(id, update, { new: true, runValidators: true })
      .select("-password -resetPasswordToken -resetPasswordExpires")
      .lean();

    if (!usuario) {
      return res.status(404).json({ error: "Usuario no encontrado" });
    }

    res.json(usuario);
  } catch (error) {
    console.error("Error PATCH /usuarios/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/usuarios/:id - Desactivar cuenta y revocar sus sesiones.
router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (String(req.user?.id || "") === String(id)) {
      return res.status(409).json({ error: "No puedes desactivar tu propia cuenta mientras tienes sesión iniciada." });
    }

    const usuario = await Usuario.findById(id);
    if (!usuario) {
      return res.status(404).json({ error: "Usuario no encontrado" });
    }

    if (usuario.rol === "admin") {
      const adminsActivos = await Usuario.countDocuments({
        rol: "admin",
        activo: { $ne: false },
      });
      if (adminsActivos <= 1) {
        return res.status(409).json({ error: "No puedes desactivar la última cuenta administradora activa." });
      }
    }

    if (usuario.idProfesor) {
      const profesor = await Profesor.findOne({ idProfesor: usuario.idProfesor });
      if (profesor?.estatus === "Activo") {
        return res.status(409).json({
          error: "Primero desactiva al profesor después de reasignar sus grupos activos.",
        });
      }
    }

    usuario.activo = false;
    await usuario.save();

    res.json({ ok: true, mensaje: "Usuario desactivado. Sus sesiones activas quedaron revocadas." });
  } catch (error) {
    console.error("Error DELETE /usuarios/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/usuarios/:id/reset-password - Generar token (sin correo)
router.post("/:id/reset-password", async (req, res) => {
  try {
    const { id } = req.params;
    const usuario = await Usuario.findById(id);
    if (!usuario) {
      return res.status(404).json({ error: "Usuario no encontrado" });
    }

    const token = crypto.randomBytes(32).toString("hex");
    const expires = Date.now() + 3600000;

    usuario.resetPasswordToken = crypto.createHash("sha256").update(token).digest("hex");
    usuario.resetPasswordExpires = new Date(expires);
    await usuario.save();

    res.json({
      ok: true,
      token: token,
      mensaje: "Token generado. Compártelo con el usuario para que restablezca su contraseña."
    });
  } catch (error) {
    console.error("Error POST /usuarios/:id/reset-password:", error);
    res.status(500).json({ error: error.message });
  }
});

export default router;