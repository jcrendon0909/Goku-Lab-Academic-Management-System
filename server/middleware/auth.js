import jwt from "jsonwebtoken";
import { getJwtSecret } from "../utils/jwtSecret.js";
import Usuario from "../models/Usuario.js";

export async function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "No autorizado" });
  }

  const token = authHeader.slice(7);
  let payload;
  try {
    payload = jwt.verify(token, getJwtSecret());
  } catch (err) {
    if (err.message?.includes("JWT_SECRET")) {
      console.error(err.message);
      return res.status(500).json({ error: "Servidor no configurado" });
    }
    return res.status(401).json({ error: "Token inválido o expirado" });
  }

  try {
    // Consultar el estado y rol vigentes permite revocar sesiones y cambios de permisos
    // sin esperar a que expire el JWT (8 horas).
    const usuario = await Usuario.findById(payload.id).select("rol activo idProfesor");
    if (!usuario || usuario.activo === false) {
      return res.status(401).json({ error: "La cuenta está inactiva o ya no existe." });
    }

    req.user = { ...payload, rol: usuario.rol, idProfesor: usuario.idProfesor || "" };
    return next();
  } catch (error) {
    return next(error);
  }
}

/**
 * Restringe el acceso a uno o más roles. Usar después de verifyToken.
 * Ej: apiProtegida.use("/pagos", requireRole("admin"), pagosRoutes)
 */
export function requireRole(...rolesPermitidos) {
  const permitidos = rolesPermitidos.map((r) => String(r).toLowerCase());
  return (req, res, next) => {
    const rol = String(req.user?.rol || "").toLowerCase();
    if (!permitidos.includes(rol)) {
      return res.status(403).json({
        error: "No tienes permisos para acceder a este recurso",
      });
    }
    next();
  };
}
