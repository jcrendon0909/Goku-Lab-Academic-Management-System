import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import Usuario from '../models/Usuario.js';
import { getJwtSecret } from '../utils/jwtSecret.js';
import { enviarCorreoReset } from '../utils/email.js';

const router = express.Router();

function escaparRegex(valor) {
    const especiales = new Set([".", "*", "+", "?", "^", "$", "{", "}", "(", ")", "|", "[", "]", "\\"]);
    return String(valor).split("").map((caracter) =>
        especiales.has(caracter) ? "\\" + caracter : caracter
    ).join("");
}


// ===== LOGIN =====
router.post('/login', async (req, res) => {
    try {
        const { usuario, password } = req.body;
        const usuarioNormalizado = String(usuario || "").trim();
        if (!usuarioNormalizado || typeof password !== "string" || !password) {
            return res.status(400).json({ error: "Usuario y contraseña son obligatorios." });
        }

        const user = await Usuario.findOne({
            usuario: { $regex: new RegExp("^" + escaparRegex(usuarioNormalizado) + "$", "i") }
        });

        if (!user || user.activo === false) {
            return res.status(401).json({ error: "Usuario o contraseña incorrectos" });
        }

        const passwordGuardada = String(user.password || "");
        const esHashBcrypt = /^\$2[aby]\$/.test(passwordGuardada);
        let passwordCorrecto = false;

        if (esHashBcrypt) {
            passwordCorrecto = await bcrypt.compare(password, passwordGuardada);
        } else if (password === passwordGuardada) {
            // Migración única de cuentas creadas por la versión antigua que guardaba
            // la contraseña en texto plano. Se convierte a bcrypt al primer acceso válido.
            user.password = await bcrypt.hash(password, 10);
            await user.save();
            passwordCorrecto = true;
        }

        if (!passwordCorrecto) {
            return res.status(401).json({ error: "Usuario o contraseña incorrectos" });
        }

        const token = jwt.sign(
            { id: user._id, rol: user.rol, usuario: user.usuario },
            getJwtSecret(),
            { expiresIn: '8h' }
        );

        res.json({
            token,
            user: {
                usuario: user.usuario,
                nombreCompleto: user.nombreCompleto,
                rol: user.rol,
                idProfesor: user.idProfesor || null // 👈 NUEVO
            }
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Error interno del servidor" });
    }
});

// ===== RECUPERACIÓN DE CONTRASEÑA =====

// POST /api/auth/forgot-password - Solicitar reset (desde login)
router.post('/forgot-password', async (req, res) => {
    try {
        const { usuario } = req.body;
        if (!usuario) {
            return res.status(400).json({ error: "El usuario es obligatorio" });
        }

        const usuarioNormalizado = String(usuario).trim();
        const user = await Usuario.findOne({
            usuario: { $regex: new RegExp("^" + escaparRegex(usuarioNormalizado) + "$", "i") },
            activo: { $ne: false },
        });

        // Respuesta genérica para evitar revelar si una cuenta existe.
        if (!user) {
            return res.json({
                ok: true,
                mensaje: "Si la cuenta existe, recibirás instrucciones para restablecer la contraseña.",
            });
        }

        // Generar token aleatorio
        const token = crypto.randomBytes(32).toString('hex');
        const expires = Date.now() + 3600000; // 1 hora

        user.resetPasswordToken = crypto.createHash('sha256').update(token).digest('hex');
        user.resetPasswordExpires = new Date(expires);
        await user.save();

        // Enviar correo sin revelar al solicitante si la cuenta existe.
        try {
            await enviarCorreoReset(user.usuario, token);
        } catch (emailError) {
            console.error("No fue posible enviar el correo de recuperación:", emailError.message);
        }

        res.json({
            ok: true,
            mensaje: "Si la cuenta existe, recibirás instrucciones para restablecer la contraseña."
        });
    } catch (error) {
        console.error('Error en forgot-password:', error);
        res.status(500).json({ error: error.message });
    }
});

// POST /api/auth/reset-password - Restablecer contraseña con token
router.post('/reset-password', async (req, res) => {
    try {
        const { token, nuevaPassword } = req.body;
        if (!token || !nuevaPassword) {
            return res.status(400).json({ error: "Faltan datos" });
        }

        const tokenHash = crypto.createHash('sha256').update(String(token)).digest('hex');
        const user = await Usuario.findOne({
            resetPasswordToken: tokenHash,
            resetPasswordExpires: { $gt: Date.now() },
            activo: { $ne: false },
        });

        if (!user) {
            return res.status(400).json({ error: "Token inválido o expirado" });
        }

        const hashed = await bcrypt.hash(nuevaPassword, 10);
        user.password = hashed;
        user.resetPasswordToken = null;
        user.resetPasswordExpires = null;
        await user.save();

        res.json({
            ok: true,
            mensaje: "Contraseña actualizada correctamente"
        });
    } catch (error) {
        console.error('Error en reset-password:', error);
        res.status(500).json({ error: error.message });
    }
});

export default router;