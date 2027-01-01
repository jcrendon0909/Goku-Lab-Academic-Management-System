import express from "express";
import mongoose from "mongoose";
import Inscripcion from "../models/Inscripcion.js";
import Pago from "../models/Pago.js";
import Abono from "../models/Abono.js";
import cache from "../utils/cache.js";
import { requireRole } from "../middleware/auth.js";
import { parseFechaCalendario, fechaHoyCalendarioMexico } from "../utils/fechasCalendario.js";
import { sincronizarPagosDesdeInscripciones } from "./pagos.js";

const router = express.Router();

// Estas operaciones contienen datos personales y financieros: solo administradores.
router.use(requireRole("admin"));

function escaparRegex(valor) {
  const especiales = new Set([".", "*", "+", "?", "^", "$", "{", "}", "(", ")", "|", "[", "]", "\\"]);
  return String(valor).split("").map((caracter) =>
    especiales.has(caracter) ? "\\" + caracter : caracter
  ).join("");
}

function validarNumero(valor, nombre, minimo, maximo = Infinity) {
  const numero = Number(valor);
  if (!Number.isFinite(numero) || numero < minimo || numero > maximo) {
    throw new Error(nombre + " debe ser un número entre " + minimo + " y " + maximo + ".");
  }
  return numero;
}

function fechaPagoConDia(fechaOriginal, dia) {
  const fecha = parseFechaCalendario(fechaOriginal);
  if (!fecha) throw new Error("Uno de los cargos tiene una fecha inválida.");
  const anio = fecha.getUTCFullYear();
  const mes = fecha.getUTCMonth();
  const ultimoDia = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(anio, mes, Math.min(dia, ultimoDia)));
}

async function actualizarInscripcionEnSesion(id, payload, usuario = "admin", session) {
  const inscripcion = await Inscripcion.findById(id).session(session);
  if (!inscripcion) throw new Error("Inscripción no encontrada.");

  const cambios = {};
  const cambiosAplicados = {};

  if (payload.montoMensualidad !== undefined) {
    const nuevo = validarNumero(payload.montoMensualidad, "La mensualidad", 0);
    if (nuevo !== inscripcion.montoMensualidad) {
      cambios.montoMensualidad = { old: inscripcion.montoMensualidad, new: nuevo };
      inscripcion.montoMensualidad = nuevo;
      cambiosAplicados.montoMensualidad = nuevo;
    }
  }

  if (payload.diaPago !== undefined) {
    const nuevo = validarNumero(payload.diaPago, "El día de pago", 1, 31);
    if (!Number.isInteger(nuevo)) throw new Error("El día de pago debe ser un entero.");
    if (nuevo !== inscripcion.diaPago) {
      cambios.diaPago = { old: inscripcion.diaPago, new: nuevo };
      inscripcion.diaPago = nuevo;
      cambiosAplicados.diaPago = nuevo;
    }
  }

  if (payload.fechaInicioPago !== undefined) {
    const nueva = parseFechaCalendario(payload.fechaInicioPago);
    if (!nueva) throw new Error("La fecha de inicio de pago es inválida.");
    const actual = parseFechaCalendario(inscripcion.fechaInicioPago);
    if (nueva.getTime() !== actual?.getTime()) {
      // No mover meses ni regenerar cargos existentes: pagoId identifica el periodo.
      const cargosExistentes = await Pago.countDocuments({
        idAlumno: inscripcion.idAlumno,
        grupoId: inscripcion.grupoId,
      }).session(session);
      if (cargosExistentes > 0) {
        throw new Error(
          "No se puede cambiar la fecha de inicio porque ya existen cargos asociados. " +
          "Los cargos y abonos históricos se conservan; para cambiar un vencimiento usa la edición del cargo correspondiente."
        );
      }
      cambios.fechaInicioPago = { old: actual, new: nueva };
      inscripcion.fechaInicioPago = nueva;
      cambiosAplicados.fechaInicioPago = nueva;
    }
  }

  if (payload.modalidad !== undefined) {
    if (typeof payload.modalidad !== "string" || !payload.modalidad.trim()) {
      throw new Error("La modalidad no es válida.");
    }
    const nuevo = payload.modalidad.trim();
    if (nuevo !== inscripcion.modalidad) {
      cambios.modalidad = { old: inscripcion.modalidad, new: nuevo };
      inscripcion.modalidad = nuevo;
      cambiosAplicados.modalidad = nuevo;
    }
  }

  if (payload.comentarios !== undefined) {
    if (typeof payload.comentarios !== "string") {
      throw new Error("Los comentarios deben ser texto.");
    }
    if (payload.comentarios !== inscripcion.comentarios) {
      cambios.comentarios = { old: inscripcion.comentarios, new: payload.comentarios };
      inscripcion.comentarios = payload.comentarios;
      cambiosAplicados.comentarios = payload.comentarios;
    }
  }

  if (payload.correcto !== undefined) {
    if (typeof payload.correcto !== "boolean") {
      throw new Error("El indicador de revisión debe ser verdadero o falso.");
    }
    if (payload.correcto !== inscripcion.correcto) {
      cambios.correcto = { old: Boolean(inscripcion.correcto), new: payload.correcto };
      inscripcion.correcto = payload.correcto;
      cambiosAplicados.correcto = payload.correcto;
    }
  }

  if (Object.keys(cambios).length === 0) {
    return { ok: true, id, mensaje: "Sin cambios." };
  }

  // Solo cargos futuros pendientes sin abonos: jamás reescribir pagados o parciales.
  const hoy = parseFechaCalendario(fechaHoyCalendarioMexico());
  const pagosConAbonos = await Abono.distinct("pagoId", {
    idAlumno: inscripcion.idAlumno,
    grupoId: inscripcion.grupoId,
    activo: { $ne: false },
  }).session(session);
  const pagosFuturos = await Pago.find({
    idAlumno: inscripcion.idAlumno,
    grupoId: inscripcion.grupoId,
    activo: { $ne: false },
    estatus: "Pendiente",
    fechaInicioPago: { $gt: hoy },
    pagoId: { $nin: pagosConAbonos },
  }).session(session);

  let cargosFuturosActualizados = 0;
  for (const pago of pagosFuturos) {
    let modificado = false;
    if (cambiosAplicados.montoMensualidad !== undefined) {
      pago.montoPago = cambiosAplicados.montoMensualidad;
      modificado = true;
    }
    if (cambiosAplicados.diaPago !== undefined) {
      pago.diaPago = cambiosAplicados.diaPago;
      pago.fechaInicioPago = fechaPagoConDia(pago.fechaInicioPago, cambiosAplicados.diaPago);
      modificado = true;
    }
    if (modificado) {
      await pago.save({ session });
      cargosFuturosActualizados++;
    }
  }

  inscripcion.historialModificaciones = inscripcion.historialModificaciones || [];
  inscripcion.historialModificaciones.push({
    fecha: new Date(),
    usuario,
    cambios,
  });
  await inscripcion.save({ session });
  if (cambiosAplicados.fechaInicioPago !== undefined) {
    await sincronizarPagosDesdeInscripciones({ session });
  }

  return {
    ok: true,
    id,
    mensaje: "Inscripción actualizada.",
    cargosFuturosActualizados,
    cambios: Object.keys(cambios),
    data: inscripcion,
  };
}

async function actualizarInscripcion(id, payload, usuario = "admin") {
  const session = await mongoose.startSession();
  let resultado;
  try {
    await session.withTransaction(async () => {
      resultado = await actualizarInscripcionEnSesion(id, payload, usuario, session);
    });
  } finally {
    await session.endSession();
  }
  cache.flushAll();
  return resultado;
}

// GET /admin/inscripciones — listado paginado con filtros.
router.get("/inscripciones", async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
    const filtro = String(req.query.filtro || "").trim();
    const grupo = String(req.query.grupo || "").trim();
    const sortFields = {
      idAlumno: "idAlumno",
      nombreAlumno: "nombreAlumno",
      grupoId: "grupoId",
      montoMensualidad: "montoMensualidad",
      diaPago: "diaPago",
      fechaInicioPago: "fechaInicioPago",
      modalidad: "modalidad",
      comentarios: "comentarios",
      estatus: "estatus",
      correcto: "correcto",
    };
    const sortField = sortFields[String(req.query.sort || "nombreAlumno")] || "nombreAlumno";
    const sortDirection = req.query.direction === "desc" ? -1 : 1;
    const query = {};

    if (filtro) {
      const regex = new RegExp(escaparRegex(filtro), "i");
      query.$or = [{ nombreAlumno: regex }, { idAlumno: regex }];
    }
    if (grupo) query.grupoId = new RegExp("^" + escaparRegex(grupo) + "$", "i");

    const [inscripciones, total] = await Promise.all([
      Inscripcion.find(query)
        .sort({ [sortField]: sortDirection, idAlumno: 1, grupoId: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Inscripcion.countDocuments(query),
    ]);

    res.json({
      inscripciones,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    console.error("Error GET /admin/inscripciones:", error);
    res.status(500).json({ error: "No fue posible consultar las inscripciones." });
  }
});

// PATCH /admin/inscripciones/:id — edición individual.
router.patch("/inscripciones/:id", async (req, res) => {
  try {
    const resultado = await actualizarInscripcion(req.params.id, req.body || {}, req.user?.usuario || "admin");
    res.json(resultado);
  } catch (error) {
    const status = error.message === "Inscripción no encontrada." ? 404 : 400;
    res.status(status).json({ ok: false, error: error.message });
  }
});

// POST /admin/inscripciones/actualizar-multiples — lote con resultado por registro.
router.post("/inscripciones/actualizar-multiples", async (req, res) => {
  const updates = req.body?.updates;
  if (!Array.isArray(updates) || updates.length === 0) {
    return res.status(400).json({ ok: false, error: "Debes enviar una lista de actualizaciones." });
  }
  if (updates.length > 100) {
    return res.status(400).json({ ok: false, error: "El máximo por lote es de 100 inscripciones." });
  }

  const resultados = [];
  for (const update of updates) {
    if (!update?.id) {
      resultados.push({ id: null, ok: false, error: "Falta el identificador de la inscripción." });
      continue;
    }
    try {
      resultados.push(await actualizarInscripcion(update.id, update, req.user?.usuario || "admin"));
    } catch (error) {
      resultados.push({ id: update.id, ok: false, error: error.message });
    }
  }

  cache.flushAll();
  const exitosos = resultados.filter((r) => r.ok).length;
  const fallidos = resultados.length - exitosos;
  res.status(fallidos ? 207 : 200).json({
    ok: fallidos === 0,
    mensaje: exitosos + " actualizadas; " + fallidos + " con error.",
    exitosos,
    fallidos,
    resultados,
  });
});

export default router;
