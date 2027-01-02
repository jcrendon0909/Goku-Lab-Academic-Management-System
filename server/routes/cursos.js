import express from "express";
import { createHash } from "node:crypto";
import { requireRole } from "../middleware/auth.js";
import Curso from "../models/Curso.js";
import Grupo from "../models/Grupo.js";
import Counter from "../models/Counter.js";
import Pago from "../models/Pago.js";
import { generarId } from "../utils/generarId.js";

const router = express.Router();

// Genera el siguiente idCurso evitando choques con IDs ya existentes.
async function generarIdCursoSeguro() {
  const cursos = await Curso.find().select("idCurso").lean();
  let maxActual = 0;
  for (const c of cursos) {
    const match = String(c.idCurso || "").match(/(\d+)\s*$/);
    if (match) {
      maxActual = Math.max(maxActual, parseInt(match[1], 10));
    }
  }

  await Counter.findOneAndUpdate(
    { nombre: "curso" },
    { $max: { secuencia: maxActual } },
    { upsert: true }
  );

  return generarId("curso");
}

router.get("/", async (req, res) => {
  try {
    const cursos = await Curso.find().lean();
    res.status(200).json(cursos);
  } catch (error) {
    console.error("ERROR GET CURSOS:", error);
    res.status(500).json({
      error: "Error al obtener cursos",
      detalle: error.message,
    });
  }
});

// ============================================================
// CREAR CURSO
// ============================================================
router.post("/", requireRole("admin"), async (req, res) => {
  let idempotencyKey = "";
  let idempotencyScope = "";
  let requestFingerprint = "";
  try {
    const body = req.body || {};
    const nombreCurso = String(body.nombreCurso || body.nombre || "").trim();
    if (!nombreCurso) return res.status(400).json({ error: "El nombre del curso es obligatorio" });
    const precioMensualidad = body.precioMensualidad !== undefined ? Number(body.precioMensualidad) : 0;
    const duracionMeses = body.duracionMeses !== undefined ? Number(body.duracionMeses) : 1;
    const nivel = String(body.nivel || "Básico").trim();
    const categoria = String(body.categoria || "").trim();
    const estatus = String(body.estatus || "Activo").trim();
    if (!Number.isFinite(precioMensualidad) || precioMensualidad < 0) return res.status(400).json({ error: "Precio inválido" });
    if (!Number.isFinite(duracionMeses) || duracionMeses < 1) return res.status(400).json({ error: "Duración inválida" });
    if (!["Básico", "Intermedio", "Avanzado"].includes(nivel)) return res.status(400).json({ error: "Nivel inválido" });
    if (!["Activo", "Inactivo"].includes(estatus)) return res.status(400).json({ error: "Estatus inválido" });

    idempotencyKey = String(req.get("Idempotency-Key") || body.idempotencyKey || "").trim();
    if (idempotencyKey && !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
      return res.status(400).json({ error: "La clave Idempotency-Key no tiene un formato válido." });
    }
    const datos = { nombreCurso, precioMensualidad, duracionMeses, nivel, categoria, estatus };
    requestFingerprint = createHash("sha256").update(JSON.stringify(datos)).digest("hex");
    idempotencyScope = idempotencyKey
      ? String(req.user?.id || req.user?.usuario || "admin") + ":POST:/cursos"
      : "";
    if (idempotencyKey) {
      const existente = await Curso.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (existente) {
        if (existente.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        }
        return res.status(200).json({ ...existente, replayed: true });
      }
    }

    const escapedNombre = nombreCurso.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&");
    const yaExiste = await Curso.findOne({ nombreCurso: new RegExp("^" + escapedNombre + "$", "i") }).lean();
    if (yaExiste) {
      if (idempotencyKey) {
        const replay = await Curso.findOne({ idempotencyScope, idempotencyKey }).lean();
        if (replay && replay.requestFingerprint === requestFingerprint) {
          return res.status(200).json({ ...replay, replayed: true });
        }
      }
      return res.status(409).json({ error: "Ya existe un curso con ese nombre" });
    }

    const idCurso = await generarIdCursoSeguro();
    const curso = new Curso({
      idCurso, ...datos,
      ...(idempotencyKey ? { idempotencyScope, idempotencyKey, requestFingerprint } : {}),
    });
    await curso.save();
    return res.status(201).json({ ...curso.toObject(), replayed: false });
  } catch (error) {
    if (error?.code === 11000 && idempotencyKey) {
      const existente = await Curso.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (existente) {
        if (existente.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        }
        return res.status(200).json({ ...existente, replayed: true });
      }
    }
    console.error("ERROR POST CURSO:", error);
    res.status(error?.code === 11000 ? 409 : 500).json({ error: error.message || "Error al crear el curso" });
  }
});

// Editar curso (todos los campos)
router.patch("/:idCurso", requireRole("admin"), async (req, res) => {
  try {
    const { idCurso } = req.params;
    const {
      nombreCurso,
      precioMensualidad,
      duracionMeses,
      nivel,
      categoria,
      estatus,
    } = req.body;

    if (
      !nombreCurso &&
      precioMensualidad === undefined &&
      duracionMeses === undefined &&
      !nivel &&
      !categoria &&
      !estatus
    ) {
      return res
        .status(400)
        .json({ error: "Al menos un campo debe ser enviado" });
    }

    const curso = await Curso.findOne({ idCurso });
    if (!curso) {
      return res.status(404).json({ error: "Curso no encontrado" });
    }

    if (nombreCurso && nombreCurso.trim() !== curso.nombreCurso) {
      const duplicado = await Curso.findOne({
        idCurso: { $ne: idCurso },
        nombreCurso: new RegExp(
          `^${nombreCurso.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
          "i"
        ),
      });
      if (duplicado) {
        return res
          .status(409)
          .json({ error: "Ya existe un curso con ese nombre" });
      }
    }

    const updateData = {};
    if (nombreCurso !== undefined) updateData.nombreCurso = nombreCurso.trim();
    if (precioMensualidad !== undefined)
      updateData.precioMensualidad = precioMensualidad;
    if (duracionMeses !== undefined) updateData.duracionMeses = duracionMeses;
    if (nivel !== undefined) updateData.nivel = nivel;
    if (categoria !== undefined) updateData.categoria = categoria;
    if (estatus !== undefined) updateData.estatus = estatus;

    const cursoActualizado = await Curso.findOneAndUpdate(
      { idCurso },
      { $set: updateData },
      { new: true }
    );

    if (nombreCurso && nombreCurso.trim() !== curso.nombreCurso) {
      await Grupo.updateMany(
        { idCurso: idCurso },
        { $set: { nombreCurso: nombreCurso.trim() } }
      );
      await Pago.updateMany(
        { nombreCurso: curso.nombreCurso },
        { $set: { nombreCurso: nombreCurso.trim() } }
      );
    }

    res.status(200).json(cursoActualizado);
  } catch (error) {
    console.error("ERROR PATCH CURSO:", error);
    res.status(500).json({
      error: "Error al actualizar el curso",
      detalle: error.message,
    });
  }
});

// Cambiar estatus
router.patch("/:idCurso/estatus", requireRole("admin"), async (req, res) => {
  try {
    const { idCurso } = req.params;
    const estatus = String(req.body?.estatus || "").trim();

    if (!["Activo", "Inactivo"].includes(estatus)) {
      return res
        .status(400)
        .json({ error: "Estatus inválido (Activo o Inactivo)" });
    }

    const curso = await Curso.findOneAndUpdate(
      { idCurso },
      { $set: { estatus } },
      { new: true }
    );

    if (!curso) {
      return res.status(404).json({ error: "Curso no encontrado" });
    }

    res.status(200).json(curso);
  } catch (error) {
    console.error("ERROR PATCH CURSO ESTATUS:", error);
    res.status(500).json({
      error: "Error al actualizar el estatus del curso",
      detalle: error.message,
    });
  }
});

// Baja lógica del curso: conservar grupos y referencias históricas.
router.delete("/:idCurso", requireRole("admin"), async (req, res) => {
  try {
    const { idCurso } = req.params;
    const curso = await Curso.findOne({ idCurso });
    if (!curso) {
      return res.status(404).json({ error: "Curso no encontrado" });
    }

    curso.estatus = "Inactivo";
    await curso.save();

    const gruposVinculados = await Grupo.countDocuments({
      $or: [{ idCurso }, { nombreCurso: curso.nombreCurso }],
    });

    res.status(200).json({
      ok: true,
      mensaje: "Curso desactivado. Se conservaron grupos e historial académico.",
      desactivado: idCurso,
      gruposVinculados,
    });
  } catch (error) {
    console.error("ERROR DELETE CURSO:", error);
    res.status(500).json({
      error: "Error al desactivar el curso",
      detalle: error.message,
    });
  }
});

export default router;