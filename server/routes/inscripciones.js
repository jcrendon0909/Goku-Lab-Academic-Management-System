import express from "express";
import { createHash } from "node:crypto";
import mongoose from "mongoose";
import { requireRole } from "../middleware/auth.js";
import Inscripcion from "../models/Inscripcion.js";
import Grupo from "../models/Grupo.js";
import Pago from "../models/Pago.js";
import Alumno from "../models/Alumno.js";
import { sincronizarPagosDesdeInscripciones } from "./pagos.js";
import cache from "../utils/cache.js";
import { parseFechaCalendario, fechaHoyCalendarioMexico } from "../utils/fechasCalendario.js";
import { obtenerAsignacionProfesorEnFecha } from "../utils/asignacionesProfesor.js";
import { obtenerPagoIdsConAbonos } from "../utils/pagosConAbonos.js";

const router = express.Router();

// ===== RUTAS DE PRUEBA =====
router.get("/buscar/:idAlumno/:grupoId", requireRole("admin"), async (req, res) => {
  try {
    const { idAlumno, grupoId } = req.params;
    const inscripciones = await Inscripcion.find({
      idAlumno: idAlumno.trim(),
      grupoId: grupoId.trim(),
    }).lean();
    res.json({ encontrados: inscripciones.length, inscripciones });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get("/test", (req, res) => {
  res.json({ ok: true, mensaje: "Ruta de inscripciones funcionando" });
});

// ============================================================
// MOVER ALUMNO A OTRO GRUPO — conserva la inscripción y los movimientos del grupo origen.
router.patch("/:idAlumno/mover", requireRole("admin"), async (req, res) => {
  const session = await mongoose.startSession();
  try {
    const { idAlumno } = req.params;
    const { nuevoGrupoId, grupoActualId } = req.body || {};
    if (!nuevoGrupoId || !grupoActualId || nuevoGrupoId.trim() === grupoActualId.trim()) {
      return res.status(400).json({
        error: "Indica un grupo origen y un grupo destino diferentes.",
      });
    }

    const fechaEfectiva = parseFechaCalendario(
      req.body?.fechaEfectiva || fechaHoyCalendarioMexico()
    );
    if (!fechaEfectiva) {
      return res.status(400).json({ error: "La fecha efectiva del cambio es inválida." });
    }
    const hoyCalendario = parseFechaCalendario(fechaHoyCalendarioMexico());
    if (fechaEfectiva < hoyCalendario) {
      return res.status(409).json({
        error: "El cambio de grupo se aplica desde hoy o hacia adelante. Un traslado retroactivo requiere conciliación explícita de asistencias y cargos para no duplicar periodos.",
      });
    }

    let resultado;
    await session.withTransaction(async () => {
      const inscripcionOrigen = await Inscripcion.findOne({
        idAlumno: idAlumno.trim(),
        grupoId: grupoActualId.trim(),
        estatus: { $in: ["Activa", "activa", "ACTIVA"] },
      }).session(session);
      if (!inscripcionOrigen) throw new Error("Inscripción activa del grupo origen no encontrada.");

      const grupoDestino = await Grupo.findOne({
        IdGrupo: nuevoGrupoId.trim(),
      }).session(session).lean();
      if (!grupoDestino) throw new Error("Grupo destino no encontrado.");
      if (String(grupoDestino.Estatus || "Activo").toLowerCase() !== "activo") {
        throw new Error("No se puede mover al alumno a un grupo inactivo.");
      }

      const fechaInicioOrigen = parseFechaCalendario(
        inscripcionOrigen.fechaInicioPago || inscripcionOrigen.fechaInscripcion
      );
      if (fechaInicioOrigen && fechaEfectiva < fechaInicioOrigen) {
        throw new Error("La fecha efectiva no puede ser anterior al inicio de la inscripción origen.");
      }

      const existenteDestino = await Inscripcion.findOne({
        idAlumno: idAlumno.trim(),
        grupoId: nuevoGrupoId.trim(),
      }).session(session);
      if (existenteDestino) {
        throw new Error(
          "Ya existe un historial de inscripción de este alumno en el grupo destino. " +
          "Debe revisarse y reactivarse de forma controlada para evitar duplicar periodos."
        );
      }

      const ocupados = await Inscripcion.countDocuments({
        grupoId: nuevoGrupoId.trim(),
        estatus: { $in: ["Activa", "activa", "ACTIVA"] },
      }).session(session);
      const capacidad = Number(grupoDestino.CapacidadMaxima ?? 8);
      if (ocupados >= capacidad) throw new Error("El grupo destino está lleno.");

      const usuario = req.user?.usuario || "admin";
      const fechaRegistro = new Date();

      inscripcionOrigen.estatus = "Baja";
      inscripcionOrigen.fechaBaja = fechaEfectiva;
      inscripcionOrigen.motivoBaja = "Cambio de grupo a " + nuevoGrupoId.trim();
      inscripcionOrigen.historialModificaciones = inscripcionOrigen.historialModificaciones || [];
      inscripcionOrigen.historialModificaciones.push({
        fecha: fechaRegistro,
        usuario,
        cambios: {
          grupoId: { de: grupoActualId.trim(), a: nuevoGrupoId.trim(), fechaEfectiva },
          estatus: { de: "Activa", a: "Baja" },
        },
      });
      await inscripcionOrigen.save({ session });

      const nuevaInscripcion = new Inscripcion({
        idAlumno: inscripcionOrigen.idAlumno,
        nombreAlumno: inscripcionOrigen.nombreAlumno,
        grupoId: nuevoGrupoId.trim(),
        modalidad: inscripcionOrigen.modalidad,
        montoMensualidad: inscripcionOrigen.montoMensualidad,
        diaPago: inscripcionOrigen.diaPago,
        fechaInicioPago: fechaEfectiva,
        comentarios: inscripcionOrigen.comentarios || "",
        fechaInscripcion: fechaEfectiva,
        estatus: "Activa",
        historialModificaciones: [{
          fecha: fechaRegistro,
          usuario,
          cambios: {
            altaPorCambioDeGrupo: {
              de: grupoActualId.trim(),
              a: nuevoGrupoId.trim(),
              fechaEfectiva,
              mensualidadHeredada: inscripcionOrigen.montoMensualidad,
            },
          },
        }],
      });
      await nuevaInscripcion.save({ session });

      const pagosConAbonos = await obtenerPagoIdsConAbonos({
        idAlumno: idAlumno.trim(),
        grupoId: grupoActualId.trim(),
      }, session);
      const pagosCancelados = await Pago.updateMany(
        {
          idAlumno: idAlumno.trim(),
          grupoId: grupoActualId.trim(),
          activo: { $ne: false },
          estatus: "Pendiente",
          fechaInicioPago: { $gt: fechaEfectiva },
          pagoId: { $nin: pagosConAbonos },
        },
        {
          $set: {
            activo: false,
            estatus: "Cancelado",
            fechaBaja: fechaRegistro,
          },
        },
        { session }
      );

      const pagosConAbonosPendientesRevision = await Pago.countDocuments({
        idAlumno: idAlumno.trim(),
        grupoId: grupoActualId.trim(),
        activo: { $ne: false },
        fechaInicioPago: { $gt: fechaEfectiva },
        pagoId: { $in: pagosConAbonos },
      }).session(session);

      resultado = {
        idAlumno: idAlumno.trim(),
        grupoAnterior: grupoActualId.trim(),
        grupoNuevo: nuevoGrupoId.trim(),
        fechaEfectiva: fechaEfectiva.toISOString(),
        pagosFuturosCancelados: pagosCancelados.modifiedCount,
        pagosConAbonosPendientesRevision,
        inscripcionNuevaId: String(nuevaInscripcion._id),
      };

      await sincronizarPagosDesdeInscripciones({ session });
    });

    cache.flushAll();

    res.status(200).json({
      ok: true,
      mensaje: "Cambio de grupo registrado sin modificar el historial financiero anterior.",
      ...resultado,
    });
  } catch (error) {
    console.error("❌ ERROR MOVER:", error);
    res.status(400).json({ ok: false, error: error.message });
  } finally {
    await session.endSession();
  }
});

// GET ALL
// ============================================================
router.get("/", requireRole("admin"), async (req, res) => {
  try {
    const inscripciones = await Inscripcion.find().lean();
    res.json(inscripciones);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// GET POR ALUMNO
// ============================================================
router.get("/alumno/:idAlumno", async (req, res) => {
  try {
    const { idAlumno } = req.params;
    if (String(req.user?.rol || "").toLowerCase() === "admin") {
      const inscripciones = await Inscripcion.find({ idAlumno }).lean();
      return res.json(inscripciones);
    }

    const idProfesor = String(req.user?.idProfesor || "");
    const grupos = idProfesor
      ? (await Grupo.find({ Estatus: "Activo" }).select("IdGrupo idProfesor nombreProfesor fechaCreacion createdAt historialProfesores").lean())
          .filter((grupo) => obtenerAsignacionProfesorEnFecha(grupo, parseFechaCalendario(fechaHoyCalendarioMexico()))?.idProfesor === idProfesor)
      : [];
    const idsGrupo = grupos.map((grupo) => grupo.IdGrupo);
    const inscripciones = idsGrupo.length
      ? await Inscripcion.find({
          idAlumno,
          grupoId: { $in: idsGrupo },
          estatus: "Activa",
        }).select("idAlumno nombreAlumno grupoId modalidad estatus fechaInscripcion").lean()
      : [];
    if (!inscripciones.length) {
      return res.status(403).json({ error: "No tienes permisos para consultar las inscripciones de este alumno." });
    }
    res.json(inscripciones);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// POST – CREAR INSCRIPCIÓN + GENERAR PAGOS
// ============================================================
router.post("/", requireRole("admin"), async (req, res) => {
  const datosSolicitud = req.body || {};
  const idempotencyKey = String(req.get("Idempotency-Key") || datosSolicitud.idempotencyKey || "").trim();
  if (idempotencyKey && !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
    return res.status(400).json({ error: "La clave Idempotency-Key no tiene un formato válido." });
  }
  const fechaInscripcionSolicitud = parseFechaCalendario(datosSolicitud.fechaInscripcion || fechaHoyCalendarioMexico());
  const fechaInicioPagoSolicitud = parseFechaCalendario(datosSolicitud.fechaInicioPago || fechaInscripcionSolicitud);
  if (!fechaInscripcionSolicitud || !fechaInicioPagoSolicitud) {
    return res.status(400).json({ error: "Fecha de inscripción inválida" });
  }
  const datosFingerprint = {
    idAlumno: String(datosSolicitud.idAlumno || "").trim(),
    grupoId: String(datosSolicitud.grupoId || "").trim(),
    modalidad: String(datosSolicitud.modalidad || "Presencial"),
    montoMensualidad: Number(datosSolicitud.montoMensualidad || 0),
    diaPago: Number(datosSolicitud.diaPago || 5),
    fechaInicioPago: datosSolicitud.fechaInicioPago ? fechaInicioPagoSolicitud.toISOString() : "",
    comentarios: String(datosSolicitud.comentarios || ""),
    fechaInscripcion: datosSolicitud.fechaInscripcion ? fechaInscripcionSolicitud.toISOString() : "",
  };
  const requestFingerprint = createHash("sha256").update(JSON.stringify(datosFingerprint)).digest("hex");
  const idempotencyScope = idempotencyKey
    ? `${String(req.user?.id || req.user?.usuario || "admin")}:POST:/inscripciones`
    : "";
  if (idempotencyKey) {
    const existente = await Inscripcion.findOne({ idempotencyScope, idempotencyKey }).lean();
    if (existente) {
      if (existente.requestFingerprint !== requestFingerprint) {
        return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
      }
      return res.status(200).json({ ok: true, mensaje: "La inscripción ya había sido creada.", inscripcion: existente, replayed: true });
    }
  }

  const session = await mongoose.startSession();
  let nuevaInscripcion;
  try {
    await session.withTransaction(async () => {
      const datos = datosSolicitud;
      if (!datos.idAlumno || !datos.grupoId) {
        const error = new Error("idAlumno y grupoId son requeridos");
        error.status = 400;
        throw error;
      }

      const grupo = await Grupo.findOne({ IdGrupo: datos.grupoId }).session(session);
      if (!grupo) {
        const error = new Error("Grupo no encontrado");
        error.status = 404;
        throw error;
      }
      if (String(grupo.Estatus || "Activo").toLowerCase() !== "activo") {
        const error = new Error("No se pueden crear inscripciones en un grupo inactivo");
        error.status = 409;
        throw error;
      }

      const alumno = await Alumno.findOne({ idAlumno: datos.idAlumno.trim() }).session(session);
      if (!alumno) {
        const error = new Error("Alumno no encontrado");
        error.status = 404;
        throw error;
      }
      if (String(alumno.estatus || "Activo").toLowerCase() !== "activo") {
        const error = new Error("El alumno está inactivo; debe reactivarse antes de crear una nueva inscripción.");
        error.status = 409;
        throw error;
      }

      nuevaInscripcion = new Inscripcion({
        idempotencyScope: idempotencyScope || undefined,
        idempotencyKey: idempotencyKey || undefined,
        requestFingerprint: idempotencyKey ? requestFingerprint : undefined,
        idAlumno: datos.idAlumno.trim(),
        nombreAlumno: alumno.nombreAlumno || datos.nombreAlumno || "",
        grupoId: datos.grupoId.trim(),
        modalidad: datos.modalidad || "Presencial",
        montoMensualidad: datos.montoMensualidad || grupo.precioMensualidad || 0,
        diaPago: datos.diaPago || 5,
        fechaInicioPago: fechaInicioPagoSolicitud,
        comentarios: datos.comentarios || "",
        fechaInscripcion: fechaInscripcionSolicitud,
        estatus: "Activa",
      });

      await nuevaInscripcion.save({ session });
      await sincronizarPagosDesdeInscripciones({ session });
    });

    cache.flushAll();
    res.status(201).json({
      ok: true,
      mensaje: "Inscripción creada y cargos sincronizados de forma atómica.",
      inscripcion: nuevaInscripcion,
      replayed: false,
    });
  } catch (error) {
    if (error?.code === 11000 && idempotencyKey) {
      const existente = await Inscripcion.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (existente) {
        if (existente.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({ error: "La clave ya se utilizó con datos diferentes.", code: "IDEMPOTENCY_KEY_REUSED" });
        }
        cache.flushAll();
        return res.status(200).json({ ok: true, mensaje: "La inscripción ya había sido creada.", inscripcion: existente, replayed: true });
      }
    }
    console.error("Error POST /inscripciones:", error);
    if (error.code === 11000) {
      return res.status(409).json({ error: "El alumno ya está inscrito en este grupo" });
    }
    res.status(error.status || 500).json({ error: error.message });
  } finally {
    await session.endSession();
  }
});

// ============================================================
// PATCH – ACTUALIZAR INSCRIPCIÓN (todos los campos + recálculo)
// ============================================================
router.patch("/:idAlumno/:grupoId", requireRole("admin"), async (req, res) => {
  const session = await mongoose.startSession();
  let respuesta;
  try {
    await session.withTransaction(async () => {
      const { idAlumno, grupoId } = req.params;
      const {
        modalidad,
        comentarios,
        montoMensualidad,
        diaPago,
        fechaInicioPago,
        estatus,
      } = req.body;

      const inscripcion = await Inscripcion.findOne({ idAlumno, grupoId }).session(session);
      if (!inscripcion) {
        const error = new Error("Inscripción no encontrada");
        error.status = 404;
        throw error;
      }

      const cambios = {};
      const historial = [];

      if (modalidad && modalidad !== inscripcion.modalidad) {
        cambios.modalidad = modalidad;
        historial.push({ campo: "modalidad", de: inscripcion.modalidad, a: modalidad });
      }
      if (comentarios !== undefined && comentarios !== inscripcion.comentarios) {
        cambios.comentarios = comentarios;
      }
      if (montoMensualidad !== undefined &&
          (!Number.isFinite(Number(montoMensualidad)) || Number(montoMensualidad) < 0)) {
        const error = new Error("La mensualidad debe ser un número mayor o igual a cero.");
        error.status = 400;
        throw error;
      }
      if (diaPago !== undefined &&
          (!Number.isInteger(Number(diaPago)) || Number(diaPago) < 1 || Number(diaPago) > 31)) {
        const error = new Error("El día de pago debe ser un entero entre 1 y 31.");
        error.status = 400;
        throw error;
      }
      if (montoMensualidad !== undefined &&
          Number(montoMensualidad) !== inscripcion.montoMensualidad) {
        cambios.montoMensualidad = Number(montoMensualidad);
        historial.push({
          campo: "montoMensualidad",
          de: inscripcion.montoMensualidad,
          a: Number(montoMensualidad),
        });
      }
      if (diaPago !== undefined && Number(diaPago) !== inscripcion.diaPago) {
        cambios.diaPago = Number(diaPago);
        historial.push({ campo: "diaPago", de: inscripcion.diaPago, a: Number(diaPago) });
      }
      if (fechaInicioPago !== undefined) {
        const fechaNueva = parseFechaCalendario(fechaInicioPago);
        const fechaActual = parseFechaCalendario(inscripcion.fechaInicioPago);
        if (!fechaNueva) {
          const error = new Error("Fecha de inicio de pago inválida");
          error.status = 400;
          throw error;
        }
        if (fechaNueva.getTime() !== fechaActual?.getTime()) {
          const cargosExistentes = await Pago.countDocuments({ idAlumno, grupoId }).session(session);
          if (cargosExistentes > 0) {
            const error = new Error(
              "No se puede cambiar la fecha base porque ya existen cargos. Los cargos y abonos se conservan; modifica el vencimiento de cada cargo futuro desde el control de pagos."
            );
            error.status = 409;
            throw error;
          }
          cambios.fechaInicioPago = fechaNueva;
          historial.push({
            campo: "fechaInicioPago",
            de: fechaActual,
            a: fechaNueva,
          });
        }
      }
      if (estatus !== undefined && estatus !== inscripcion.estatus) {
        const error = new Error(
          "El estatus se cambia mediante las acciones Dar de baja o Finalizar curso para conservar el historial."
        );
        error.status = 400;
        throw error;
      }

      if (Object.keys(cambios).length === 0) {
        respuesta = { ok: true, mensaje: "Sin cambios", inscripcion };
        return;
      }

      Object.assign(inscripcion, cambios);
      if (historial.length > 0) {
        inscripcion.historialModificaciones = inscripcion.historialModificaciones || [];
        inscripcion.historialModificaciones.push({
          fecha: new Date(),
          usuario: req.user?.usuario || "admin",
          cambios: historial,
        });
      }
      await inscripcion.save({ session });

      let pagosActualizados = 0;
      if (cambios.fechaInicioPago !== undefined) {
        await sincronizarPagosDesdeInscripciones({ session });
      } else if (
        cambios.montoMensualidad !== undefined ||
        cambios.diaPago !== undefined
      ) {
        const hoy = parseFechaCalendario(fechaHoyCalendarioMexico());
        const pagosConAbonos = await obtenerPagoIdsConAbonos({ idAlumno, grupoId }, session);
        const pagosAfectados = await Pago.find({
          idAlumno,
          grupoId,
          estatus: "Pendiente",
          activo: { $ne: false },
          fechaInicioPago: { $gt: hoy },
          pagoId: { $nin: pagosConAbonos },
        }).session(session);

        for (const pago of pagosAfectados) {
          if (cambios.montoMensualidad !== undefined) {
            pago.montoPago = cambios.montoMensualidad;
          }
          if (cambios.diaPago !== undefined) {
            const mesActual = parseFechaCalendario(pago.fechaInicioPago);
            const nuevoDia = cambios.diaPago;
            const anio = mesActual.getUTCFullYear();
            const mes = mesActual.getUTCMonth();
            const ultimoDiaMes = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
            const diaReal = Math.min(nuevoDia, ultimoDiaMes);
            pago.diaPago = nuevoDia;
            pago.fechaInicioPago = new Date(Date.UTC(anio, mes, diaReal));
          }
          await pago.save({ session });
          pagosActualizados++;
        }
      }

      respuesta = {
        ok: true,
        mensaje: "Inscripción actualizada",
        inscripcion,
        pagosActualizados,
      };
    });

    cache.flushAll();
    res.json(respuesta);
  } catch (error) {
    console.error("Error PATCH /inscripciones:", error);
    res.status(error.status || 500).json({ error: error.message });
  } finally {
    await session.endSession();
  }
});

// ============================================================
// DELETE – Dar de baja la inscripción sin borrar el historial financiero.
// El modo "full" queda bloqueado: los cargos y abonos son registros contables.
router.delete("/:idAlumno/:grupoId", requireRole("admin"), async (req, res) => {
  if (req.query.mode === "full") {
    return res.status(409).json({
      ok: false,
      error: "El borrado físico de inscripciones, cargos y abonos está deshabilitado para proteger el historial financiero.",
    });
  }

  const session = await mongoose.startSession();
  let resultado;
  try {
    await session.withTransaction(async () => {
      const { idAlumno, grupoId } = req.params;
      const inscripcion = await Inscripcion.findOne({ idAlumno, grupoId }).session(session);
      if (!inscripcion) {
        const error = new Error("Inscripción no encontrada");
        error.status = 404;
        throw error;
      }
      if (inscripcion.estatus === "Baja") {
        const error = new Error("La inscripción ya está dada de baja.");
        error.status = 409;
        throw error;
      }

      const fechaEfectiva = parseFechaCalendario(
        req.body?.fechaBaja || fechaHoyCalendarioMexico()
      );
      if (!fechaEfectiva) {
        const error = new Error("La fecha efectiva de baja es inválida.");
        error.status = 400;
        throw error;
      }
      const motivoBaja = String(req.body?.motivoBaja || "Baja de inscripción").trim();
      if (!["Activa", "activa", "ACTIVA", "Inactiva", "inactiva"].includes(inscripcion.estatus)) {
        const error = new Error(
          "Solo se puede dar de baja una inscripción activa o inactiva. Las finalizadas conservan su estado."
        );
        error.status = 409;
        throw error;
      }

      const fechaInicioInscripcion = parseFechaCalendario(
        inscripcion.fechaInicioPago || inscripcion.fechaInscripcion
      );
      if (fechaInicioInscripcion && fechaEfectiva < fechaInicioInscripcion) {
        const error = new Error("La fecha de baja no puede ser anterior al inicio de la inscripción.");
        error.status = 400;
        throw error;
      }

      const estatusAnterior = inscripcion.estatus;
      inscripcion.estatus = "Baja";
      inscripcion.fechaBaja = fechaEfectiva;
      inscripcion.motivoBaja = motivoBaja;
      inscripcion.historialModificaciones = inscripcion.historialModificaciones || [];
      inscripcion.historialModificaciones.push({
        fecha: new Date(),
        usuario: req.user?.usuario || "admin",
        cambios: {
          estatus: { de: estatusAnterior, a: "Baja" },
          fechaBaja: fechaEfectiva,
          motivoBaja,
        },
      });
      await inscripcion.save({ session });

      const pagosConAbonos = await obtenerPagoIdsConAbonos({ idAlumno, grupoId }, session);
      const filtroFuturos = {
        idAlumno,
        grupoId,
        activo: { $ne: false },
        fechaInicioPago: { $gt: fechaEfectiva },
      };
      const pagosCancelados = await Pago.updateMany(
        {
          ...filtroFuturos,
          estatus: "Pendiente",
          pagoId: { $nin: pagosConAbonos },
        },
        {
          $set: {
            activo: false,
            estatus: "Cancelado",
            fechaBaja: new Date(),
          },
        },
        { session }
      );

      const pagosConAbonosPendientesRevision = await Pago.countDocuments({
        ...filtroFuturos,
        pagoId: { $in: pagosConAbonos },
      }).session(session);

      await sincronizarPagosDesdeInscripciones({ session });
      resultado = {
        fechaEfectiva: fechaEfectiva.toISOString(),
        pagosFuturosCancelados: pagosCancelados.modifiedCount,
        pagosConAbonosPendientesRevision,
      };
    });

    cache.flushAll();
    res.json({
      ok: true,
      mensaje: "Baja registrada. El historial de cargos y abonos se conservó.",
      ...resultado,
      pagosBorrados: 0,
      abonosBorrados: 0,
    });
  } catch (error) {
    console.error("Error DELETE /inscripciones:", error);
    res.status(error.status || 500).json({ error: error.message });
  } finally {
    await session.endSession();
  }
});

// GET POR GRUPO
// ============================================================
router.get("/grupo/:grupoId", async (req, res) => {
  try {
    const { grupoId } = req.params;
    const esAdmin = String(req.user?.rol || "").toLowerCase() === "admin";
    if (!esAdmin) {
      const grupo = await Grupo.findOne({
        IdGrupo: grupoId,
        Estatus: "Activo",
      }).lean();
      const asignacion = grupo && obtenerAsignacionProfesorEnFecha(
        grupo,
        parseFechaCalendario(fechaHoyCalendarioMexico())
      );
      if (!grupo || asignacion?.idProfesor !== String(req.user?.idProfesor || "")) {
        return res.status(403).json({ error: "No tienes permisos para consultar este grupo." });
      }
    }

    const consulta = Inscripcion.find({ grupoId, estatus: "Activa" });
    const inscripciones = esAdmin
      ? await consulta.lean()
      : await consulta.select("idAlumno nombreAlumno grupoId modalidad estatus fechaInscripcion").lean();
    res.status(200).json(inscripciones);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// FINALIZAR CURSO
// ============================================================
router.patch("/:idAlumno/:grupoId/finalizar", requireRole("admin"), async (req, res) => {
  let session;
  try {
    const { idAlumno, grupoId } = req.params;
    const { fechaFin } = req.body;

    if (!fechaFin) {
      return res.status(400).json({ error: "Debes especificar la fecha de finalización" });
    }

    const fechaCorte = parseFechaCalendario(fechaFin);
    if (!fechaCorte) {
      return res.status(400).json({ error: "Fecha de finalización inválida" });
    }

    session = await mongoose.startSession();
    let resultado;

    await session.withTransaction(async () => {
      const inscripcion = await Inscripcion.findOne({ idAlumno, grupoId }).session(session);
      if (!inscripcion) {
        const error = new Error("Inscripción no encontrada");
        error.status = 404;
        throw error;
      }
      if (!["Activa", "activa", "ACTIVA"].includes(inscripcion.estatus)) {
        const error = new Error(
          "Solo se puede finalizar una inscripción activa. Las bajas se conservan como Baja."
        );
        error.status = 409;
        throw error;
      }

      const fechaInicio = parseFechaCalendario(
        inscripcion.fechaInicioPago || inscripcion.fechaInscripcion
      );
      if (fechaInicio && fechaCorte < fechaInicio) {
        const error = new Error(
          "La fecha de finalización no puede ser anterior al inicio de la inscripción."
        );
        error.status = 400;
        throw error;
      }

      inscripcion.historialModificaciones = inscripcion.historialModificaciones || [];
      inscripcion.historialModificaciones.push({
        fecha: new Date(),
        usuario: req.user?.usuario || "admin",
        cambios: {
          estatus: { de: inscripcion.estatus, a: "Finalizada" },
          fechaFin: fechaCorte,
        },
      });
      inscripcion.estatus = "Finalizada";
      inscripcion.fechaFin = fechaCorte;
      await inscripcion.save({ session });

      const pagosConAbonos = await obtenerPagoIdsConAbonos({ idAlumno, grupoId }, session);
      const pagosFuturos = await Pago.updateMany(
        {
          idAlumno,
          grupoId,
          activo: { $ne: false },
          estatus: "Pendiente",
          fechaInicioPago: { $gt: fechaCorte },
          pagoId: { $nin: pagosConAbonos },
        },
        {
          $set: {
            activo: false,
            estatus: "Cancelado",
            fechaBaja: new Date(),
          },
        },
        { session }
      );
      const pagosConAbonosPendientesRevision = await Pago.countDocuments({
        idAlumno,
        grupoId,
        activo: { $ne: false },
        fechaInicioPago: { $gt: fechaCorte },
        pagoId: { $in: pagosConAbonos },
      }).session(session);

      await sincronizarPagosDesdeInscripciones({ session });
      resultado = {
        inscripcion,
        pagosDesactivados: pagosFuturos.modifiedCount,
        pagosConAbonosPendientesRevision,
        fechaCorte: fechaCorte.toISOString(),
      };
    });

    cache.flushAll();
    res.json({
      ok: true,
      mensaje: "Curso finalizado correctamente",
      data: resultado,
    });
  } catch (error) {
    console.error("❌ Error PATCH /inscripciones/finalizar:", error);
    res.status(error.status || 500).json({ error: error.message });
  } finally {
    if (session) await session.endSession();
  }
});

export default router;