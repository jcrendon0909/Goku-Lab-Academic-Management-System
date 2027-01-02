import express from "express";
import { createHmac } from "node:crypto";
import { getJwtSecret } from "../utils/jwtSecret.js";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { requireRole } from "../middleware/auth.js";
import Profesor from "../models/Profesor.js";
import Usuario from "../models/Usuario.js";
import Grupo from "../models/Grupo.js";
import { obtenerAsignacionProfesorEnFecha } from "../utils/asignacionesProfesor.js";
import { parseFechaCalendario, fechaHoyCalendarioMexico } from "../utils/fechasCalendario.js";
import Inscripcion from "../models/Inscripcion.js";
import { generarId } from "../utils/generarId.js";

const router = express.Router();

async function contarGruposAsignadosActualmente(idProfesor, session = null) {
  const consulta = Grupo.find({ Estatus: "Activo" });
  if (session) consulta.session(session);
  const grupos = await consulta.lean();
  const hoy = parseFechaCalendario(fechaHoyCalendarioMexico());
  return grupos.filter((grupo) =>
    obtenerAsignacionProfesorEnFecha(grupo, hoy)?.idProfesor === String(idProfesor)
  ).length;
}

// ============================================================
// GET / - Obtener todos los profesores (solo admin)
// ============================================================
router.get("/", async (req, res) => {
  try {
    const esAdmin = String(req.user?.rol || "").toLowerCase() === "admin";
    const profesores = esAdmin
      ? await Profesor.find().sort({ nombre: 1 }).lean()
      : await Profesor.find({ estatus: "Activo" })
          .select("idProfesor nombre estatus")
          .sort({ nombre: 1 })
          .lean();
    res.json(profesores);
  } catch (error) {
    console.error("❌ GET /profesores:", error);
    res.status(500).json({ error: "Error al obtener profesores", detalle: error.message });
  }
});

// ============================================================
// GET /:id - Obtener un profesor por ID
// ============================================================
router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (String(req.user?.rol || "").toLowerCase() !== "admin" &&
        String(req.user?.idProfesor || "") !== String(id)) {
      return res.status(403).json({ error: "Solo puedes consultar tu propio perfil." });
    }
    const profesor = await Profesor.findOne({ idProfesor: id }).lean();
    if (!profesor) {
      return res.status(404).json({ error: "Profesor no encontrado" });
    }
    res.json(profesor);
  } catch (error) {
    console.error("❌ GET /profesores/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// POST / - Crear un profesor (con opción de crear usuario)
// ============================================================
router.post("/", requireRole("admin"), async (req, res) => {
  const session = await mongoose.startSession();
  let nuevoProfesor;
  let replayed = false;
  let idempotencyKey = "";
  let idempotencyScope = "";
  let requestFingerprint = "";
  try {
    const body = req.body || {};
    const {
      nombre, telefono, email, fechaNacimiento, tipoPago,
      salarioPorHora, salarioMensual, estatus, crearUsuario,
      usuario, password,
    } = body;

    idempotencyKey = String(req.get("Idempotency-Key") || body.idempotencyKey || "").trim();
    if (idempotencyKey && !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
      return res.status(400).json({ error: "La clave Idempotency-Key no tiene un formato válido." });
    }
    if (typeof nombre !== "string" || !nombre.trim()) {
      return res.status(400).json({ error: "El nombre es obligatorio" });
    }
    const tipoPagoValidado = tipoPago || "fijo_mensual";
    if (!["por_hora", "fijo_mensual"].includes(tipoPagoValidado)) {
      return res.status(400).json({ error: "Tipo de pago inválido." });
    }
    const salarioHoraNumero = Number(salarioPorHora ?? 0);
    const salarioMensualNumero = Number(salarioMensual ?? 0);
    if (!Number.isFinite(salarioHoraNumero) || salarioHoraNumero < 0 ||
        !Number.isFinite(salarioMensualNumero) || salarioMensualNumero < 0) {
      return res.status(400).json({ error: "Los salarios deben ser importes numéricos no negativos." });
    }
    if (crearUsuario &&
        (typeof usuario !== "string" || !usuario.trim() ||
         typeof password !== "string" || !password.trim())) {
      return res.status(400).json({ error: "Usuario y contraseña son requeridos" });
    }

    const usuarioNormalizado = crearUsuario ? String(usuario).trim().toLowerCase() : "";
    const datosFingerprint = {
      nombre: nombre.trim(),
      telefono: String(telefono || ""),
      email: String(email || ""),
      fechaNacimiento: fechaNacimiento ? String(fechaNacimiento) : null,
      tipoPago: tipoPagoValidado,
      salarioPorHora: tipoPagoValidado === "por_hora" ? salarioHoraNumero : 0,
      salarioMensual: tipoPagoValidado === "fijo_mensual" ? salarioMensualNumero : 0,
      estatus: String(estatus || "Activo"),
      crearUsuario: Boolean(crearUsuario),
      usuario: usuarioNormalizado,
      // HMAC con el secreto JWT: no se almacena un hash simple de la contraseña.
      password: crearUsuario ? String(password) : "",
    };
    requestFingerprint = createHmac("sha256", getJwtSecret())
      .update(JSON.stringify(datosFingerprint))
      .digest("hex");
    idempotencyScope = idempotencyKey
      ? `${String(req.user?.id || req.user?.usuario || "admin")}:POST:/profesores`
      : "";
    if (idempotencyKey) {
      const existente = await Profesor.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (existente) {
        if (existente.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        }
        return res.status(200).json({ ...existente, replayed: true });
      }
    }

    const nuevoId = await generarId("profesor");
    const passwordHash = crearUsuario ? await bcrypt.hash(password, 10) : null;

    await session.withTransaction(async () => {
      if (idempotencyKey) {
        const profesorExistente = await Profesor.findOne({ idempotencyScope, idempotencyKey }).session(session);
        if (profesorExistente) {
          if (profesorExistente.requestFingerprint !== requestFingerprint) {
            const error = new Error("La clave ya se utilizó con datos diferentes.");
            error.status = 409;
            error.code = "IDEMPOTENCY_KEY_REUSED";
            throw error;
          }
          nuevoProfesor = profesorExistente;
          replayed = true;
          return;
        }
      }
      if (crearUsuario) {
        const usuarioExistente = await Usuario.findOne({ usuario: usuarioNormalizado }).session(session);
        if (usuarioExistente) {
          const error = new Error("El nombre de usuario ya está en uso");
          error.status = 409;
          throw error;
        }
      }

      nuevoProfesor = new Profesor({
        idProfesor: nuevoId,
        nombre: nombre.trim(),
        telefono: telefono || "",
        email: email || "",
        fechaNacimiento: fechaNacimiento || null,
        tipoPago: tipoPagoValidado,
        salarioPorHora: tipoPagoValidado === "por_hora" ? salarioHoraNumero : 0,
        salarioMensual: tipoPagoValidado === "fijo_mensual" ? salarioMensualNumero : 0,
        estatus: estatus || "Activo",
        ...(idempotencyKey ? { idempotencyScope, idempotencyKey, requestFingerprint } : {}),
      });
      await nuevoProfesor.save({ session });

      if (crearUsuario) {
        const nuevoUsuario = new Usuario({
          usuario: usuarioNormalizado,
          password: passwordHash,
          nombreCompleto: nombre.trim(),
          rol: "profesor",
          idProfesor: nuevoId,
          activo: true,
        });
        await nuevoUsuario.save({ session });
      }
    });

    return res.status(replayed ? 200 : 201).json({ ...nuevoProfesor.toObject(), replayed });
  } catch (error) {
    if (error?.code === 11000 && idempotencyKey) {
      const existente = await Profesor.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (existente) {
        if (existente.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        }
        return res.status(200).json({ ...existente, replayed: true });
      }
    }
    console.error("❌ POST /profesores:", error);
    res.status(error.status || (error.code === 11000 ? 409 : 500)).json({ error: error.message });
  } finally {
    await session.endSession();
  }
});

// ============================================================
// PATCH /:id - Actualizar un profesor (todos los campos)
// ============================================================
router.patch("/:id", requireRole("admin"), async (req, res) => {
  const session = await mongoose.startSession();
  let resultado;
  try {
    await session.withTransaction(async () => {
      const { id } = req.params;
      const {
        nombre,
        telefono,
        email,
        fechaNacimiento,
        tipoPago,
        salarioPorHora,
        salarioMensual,
        estatus,
      } = req.body;

      const profesor = await Profesor.findOne({ idProfesor: id }).session(session);
      if (!profesor) {
        const error = new Error("Profesor no encontrado");
        error.status = 404;
        throw error;
      }

      if (nombre !== undefined) {
        if (typeof nombre !== "string" || !nombre.trim()) {
          const error = new Error("El nombre es obligatorio.");
          error.status = 400;
          throw error;
        }
        profesor.nombre = nombre.trim();
      }
      for (const [campo, valor] of [["salarioPorHora", salarioPorHora], ["salarioMensual", salarioMensual]]) {
        if (valor !== undefined && (!Number.isFinite(Number(valor)) || Number(valor) < 0)) {
          const error = new Error("Los salarios deben ser importes numéricos no negativos.");
          error.status = 400;
          throw error;
        }
      }
      if (telefono !== undefined) profesor.telefono = telefono;
      if (email !== undefined) profesor.email = email;
      if (fechaNacimiento !== undefined) profesor.fechaNacimiento = fechaNacimiento;
      if (tipoPago !== undefined) {
        if (!["por_hora", "fijo_mensual"].includes(tipoPago)) {
          const error = new Error("Tipo de pago inválido.");
          error.status = 400;
          throw error;
        }
        profesor.tipoPago = tipoPago;
        if (tipoPago === "por_hora") {
          profesor.salarioMensual = 0;
          if (salarioPorHora !== undefined) profesor.salarioPorHora = Number(salarioPorHora);
        } else {
          profesor.salarioPorHora = 0;
          if (salarioMensual !== undefined) profesor.salarioMensual = Number(salarioMensual);
        }
      } else {
        if (salarioPorHora !== undefined && profesor.tipoPago === "por_hora") {
          profesor.salarioPorHora = salarioPorHora;
        }
        if (salarioMensual !== undefined && profesor.tipoPago === "fijo_mensual") {
          profesor.salarioMensual = salarioMensual;
        }
      }
      if (estatus !== undefined) {
        if (!["Activo", "Inactivo"].includes(estatus)) {
          const error = new Error("Estatus inválido.");
          error.status = 400;
          throw error;
        }
        if (estatus === "Inactivo") {
          const gruposActivos = await contarGruposAsignadosActualmente(id, session);
          if (gruposActivos > 0) {
            const error = new Error("Reasigna primero los grupos activos de este profesor para conservar la continuidad académica.");
            error.status = 409;
            error.gruposActivos = gruposActivos;
            throw error;
          }
        }
        profesor.estatus = estatus;
      }

      await profesor.save({ session });
      if (estatus !== undefined || nombre !== undefined) {
        const usuarioVinculado = await Usuario.findOne({ idProfesor: id }).session(session);
        if (usuarioVinculado) {
          if (estatus !== undefined) usuarioVinculado.activo = estatus === "Activo";
          if (nombre !== undefined) usuarioVinculado.nombreCompleto = String(nombre).trim();
          await usuarioVinculado.save({ session });
        }
      }

      resultado = profesor;
    });

    res.json({
      ok: true,
      mensaje: "Profesor actualizado",
      profesor: resultado,
    });
  } catch (error) {
    console.error("❌ PATCH /profesores/:id:", error);
    res.status(error.status || 500).json({
      error: error.message,
      ...(error.gruposActivos !== undefined ? { gruposActivos: error.gruposActivos } : {}),
    });
  } finally {
    await session.endSession();
  }
});

// ============================================================
// PATCH /:id/estatus - Cambiar estatus (Activo/Inactivo)
// ============================================================
router.patch("/:id/estatus", requireRole("admin"), async (req, res) => {
  const session = await mongoose.startSession();
  let resultado;
  try {
    await session.withTransaction(async () => {
      const { id } = req.params;
      const { estatus } = req.body;
      if (!estatus || !["Activo", "Inactivo"].includes(estatus)) {
        const error = new Error("Estatus inválido");
        error.status = 400;
        throw error;
      }
      if (estatus === "Inactivo") {
        const gruposActivos = await contarGruposAsignadosActualmente(id, session);
        if (gruposActivos > 0) {
          const error = new Error("Reasigna primero los grupos activos de este profesor para conservar la continuidad académica.");
          error.status = 409;
          error.gruposActivos = gruposActivos;
          throw error;
        }
      }

      const profesor = await Profesor.findOne({ idProfesor: id }).session(session);
      if (!profesor) {
        const error = new Error("Profesor no encontrado");
        error.status = 404;
        throw error;
      }
      profesor.estatus = estatus;
      await profesor.save({ session });

      const usuarioVinculado = await Usuario.findOne({ idProfesor: id }).session(session);
      if (usuarioVinculado) {
        usuarioVinculado.activo = estatus === "Activo";
        await usuarioVinculado.save({ session });
      }
      resultado = profesor;
    });

    res.json({
      ok: true,
      mensaje: `Estatus actualizado a ${resultado.estatus}`,
      profesor: resultado,
    });
  } catch (error) {
    console.error("❌ PATCH /profesores/:id/estatus:", error);
    res.status(error.status || 500).json({
      error: error.message,
      ...(error.gruposActivos !== undefined ? { gruposActivos: error.gruposActivos } : {}),
    });
  } finally {
    await session.endSession();
  }
});

// ============================================================
// DELETE /:id - Baja lógica del profesor, conservando grupos y nómina.
// ============================================================
router.delete("/:id", requireRole("admin"), async (req, res) => {
  const session = await mongoose.startSession();
  let resultado;
  try {
    await session.withTransaction(async () => {
      const { id } = req.params;
      const profesor = await Profesor.findOne({ idProfesor: id }).session(session);
      if (!profesor) {
        const error = new Error("Profesor no encontrado");
        error.status = 404;
        throw error;
      }
      const gruposActivos = await contarGruposAsignadosActualmente(id);
      if (gruposActivos > 0) {
        const error = new Error("Reasigna primero los grupos activos de este profesor para conservar la continuidad académica.");
        error.status = 409;
        error.gruposActivos = gruposActivos;
        throw error;
      }

      profesor.estatus = "Inactivo";
      await profesor.save({ session });

      const usuario = await Usuario.findOne({ idProfesor: id }).session(session);
      if (usuario) {
        usuario.activo = false;
        await usuario.save({ session });
      }
      resultado = profesor;
    });

    res.json({
      ok: true,
      mensaje: "Profesor desactivado. Se conservaron sus grupos, sesiones y registros históricos.",
      profesor: resultado,
    });
  } catch (error) {
    console.error("❌ DELETE /profesores/:id:", error);
    res.status(error.status || 500).json({
      error: error.message,
      ...(error.gruposActivos !== undefined ? { gruposActivos: error.gruposActivos } : {}),
    });
  } finally {
    await session.endSession();
  }
});

// ============================================================
// 🆕 GET /:id/grupos - Obtener grupos de un profesor con alumnos
// ============================================================
router.get("/:id/grupos", requireRole("admin"), async (req, res) => {
  try {
    const { id } = req.params;

    // Verificar que el profesor existe
    const profesor = await Profesor.findOne({ idProfesor: id });
    if (!profesor) {
      return res.status(404).json({ error: "Profesor no encontrado" });
    }

    // Obtener grupos activos del profesor
    const grupos = await Grupo.find({
      idProfesor: id,
      Estatus: "Activo",
    }).lean();

    // Para cada grupo, obtener los alumnos inscritos
    const gruposConAlumnos = await Promise.all(
      grupos.map(async (grupo) => {
        const inscripciones = await Inscripcion.find({
          grupoId: grupo.IdGrupo,
          estatus: "Activa",
        }).lean();
        return {
          ...grupo,
          alumnos: inscripciones.map((ins) => ({
            idAlumno: ins.idAlumno,
            nombreAlumno: ins.nombreAlumno,
            modalidad: ins.modalidad,
          })),
          totalAlumnos: inscripciones.length,
        };
      })
    );

    res.json(gruposConAlumnos);
  } catch (error) {
    console.error("❌ GET /profesores/:id/grupos:", error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// 🆕 GET /mis-grupos - Obtener grupos del profesor autenticado
// ============================================================
router.get("/mis-grupos", async (req, res) => {
  try {
    // Obtener idProfesor del usuario autenticado (debe venir del middleware de auth)
    const idProfesor = req.user?.idProfesor;
    if (!idProfesor) {
      return res.status(401).json({ error: "No autorizado" });
    }

    // Redirigir al endpoint de grupos con el id del profesor
    const grupos = (await Grupo.find({ Estatus: "Activo" }).lean())
      .map((grupo) => {
        const asignacion = obtenerAsignacionProfesorEnFecha(grupo, parseFechaCalendario(fechaHoyCalendarioMexico()));
        return asignacion ? { ...grupo, idProfesor: asignacion.idProfesor, nombreProfesor: asignacion.nombreProfesor } : grupo;
      })
      .filter((grupo) => String(grupo.idProfesor || "") === String(idProfesor));

    const gruposConAlumnos = await Promise.all(
      grupos.map(async (grupo) => {
        const inscripciones = await Inscripcion.find({
          grupoId: grupo.IdGrupo,
          estatus: "Activa",
        }).lean();
        return {
          ...grupo,
          alumnos: inscripciones.map((ins) => ({
            idAlumno: ins.idAlumno,
            nombreAlumno: ins.nombreAlumno,
            modalidad: ins.modalidad,
          })),
          totalAlumnos: inscripciones.length,
        };
      })
    );

    res.json(gruposConAlumnos);
  } catch (error) {
    console.error("❌ GET /profesores/mis-grupos:", error);
    res.status(500).json({ error: error.message });
  }
});

export default router;