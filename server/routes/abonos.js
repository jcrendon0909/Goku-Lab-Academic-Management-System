import express from "express";
import mongoose from "mongoose";
import { requireRole } from "../middleware/auth.js";
import Abono from "../models/Abono.js";
import Pago from "../models/Pago.js";
import Inscripcion from "../models/Inscripcion.js";
import Alumno from "../models/Alumno.js";
import { generarId } from "../utils/generarId.js";
import { crearPagoId } from "../utils/pagos.js";
import cache from "../utils/cache.js";
import { parseFechaCalendario, fechaHoyCalendarioMexico } from "../utils/fechasCalendario.js";

const router = express.Router();

// Datos financieros y operaciones administrativas: acceso exclusivo de administradores.
router.use(requireRole("admin"));

// Los abonos son fechas de calendario: se guardan a medianoche UTC.
function parseFechaAbono(raw) {
  return parseFechaCalendario(raw || fechaHoyCalendarioMexico());
}

// ============================================================
// Helper: recalcular Pago basado en sus abonos
// ============================================================
async function recalcularPagoDesdeAbonos(
  pagoId,
  { preservarPagadoConDescuentoLegacy = false, session = null } = {}
) {
  const pagoQuery = Pago.findOne({ pagoId });
  if (session) pagoQuery.session(session);
  const pago = await pagoQuery;
  if (!pago) return { ok: false, reason: 'Pago no encontrado' };

  if (pago.tipoPago === 'adelantado') {
    return {
      ok: true,
      skipped: true,
      reason: 'Es un anticipo, no se recalcula automáticamente',
    };
  }

  const abonosQuery = Abono.find({
    activo: { $ne: false },
    $or: [{ pagoId }, { "aplicaciones.pagoId": pagoId }],
  }).lean();
  if (session) abonosQuery.session(session);
  const abonos = await abonosQuery;
  const tieneAbonos = abonos.length > 0;
  const abonosDelCargo = abonos.filter(abono => String(abono.pagoId) === String(pagoId));
  const totalAbonado = abonos.reduce((s, a) => {
    if (a.esquemaAplicacion === "periodos") {
      return s + (a.aplicaciones || []).filter(x => String(x.pagoId) === String(pagoId))
        .reduce((n, x) => n + (Number(x.montoAplicado) || 0), 0);
    }
    return s + (String(a.pagoId) === String(pagoId) ? (Number(a.montoAbono) || 0) : 0);
  }, 0);
  // En datos históricos existen movimientos de $0 usados como marcadores de
  // "mes sin pago". Si todos los movimientos son cero y el cargo ya estaba
  // Pagado, conservar su estado y fecha históricos; no convertirlo en Parcial.
  const soloMarcadoresCeroHistoricos =
    tieneAbonos &&
    abonosDelCargo.length > 0 &&
    abonosDelCargo.every((abono) => (Number(abono.montoAbono) || 0) === 0 && !abono.esDescuento) &&
    pago.estatus === "Pagado" &&
    Boolean(pago.fechaPago);
  const condonacionCeroHistorica =
    tieneAbonos &&
    pago.estatus === "Pagado" &&
    Boolean(pago.fechaPago) &&
    abonosDelCargo.some((abono) =>
      (Number(abono.montoAbono) || 0) === 0 &&
      !abono.esDescuento &&
      /mes sin pago|abonado en \$0/i.test(String(abono.notas || ""))
    );
  const condonacionExplicitaTotal = abonosDelCargo.some((abono) =>
    abono.esDescuento && Number(abono.descuentoPorcentaje) >= 100
  );
  const preservarDescuentoHistorico =
    preservarPagadoConDescuentoLegacy &&
    !condonacionExplicitaTotal &&
    pago.estatus === "Pagado" &&
    Number(pago.descuentoAplicado) > 0 &&
    totalAbonado > 0;
  const preservarEstadoHistorico =
    soloMarcadoresCeroHistoricos || condonacionCeroHistorica || preservarDescuentoHistorico;
  const descuentoAplicado = preservarEstadoHistorico
    ? Number(pago.descuentoAplicado) || 0
    : abonosDelCargo.reduce(
    (maximo, abono) => {
      if (!abono.esDescuento) return maximo;
      const porcentaje = Math.min(
        Math.max(Number(abono.descuentoPorcentaje) || 0, 0),
        100
      );
      return Math.max(maximo, porcentaje);
    },
    0
  );
  const montoObjetivo = pago.montoPago * (1 - descuentoAplicado / 100);

  let nuevoEstatus = preservarEstadoHistorico ? pago.estatus : "Pendiente";
  let nuevaFechaPago = preservarEstadoHistorico ? pago.fechaPago : null;

  if (!preservarEstadoHistorico && tieneAbonos && totalAbonado >= montoObjetivo) {
    nuevoEstatus = "Pagado";
    const ultimo = [...abonos].sort(
      (a, b) => new Date(b.fechaAbono).getTime() - new Date(a.fechaAbono).getTime()
    )[0];
    nuevaFechaPago = ultimo.fechaAbono;
  } else if (!preservarEstadoHistorico && totalAbonado > 0) {
    nuevoEstatus = "Parcial";
  }

  pago.estatus = nuevoEstatus;
  pago.fechaPago = nuevaFechaPago;
  pago.descuentoAplicado = descuentoAplicado;
  await pago.save(session ? { session } : undefined);

  return {
    ok: true,
    pagoId,
    nuevoEstatus,
    totalAbonado,
    abonosCount: abonos.length,
  };
}

// Recalcula la distribución de un abono nuevo/editado sin alterar movimientos históricos.
async function redistribuirAbonoPorPeriodos(abono, { session = null } = {}) {
  const idsAnteriores = (abono.aplicaciones || []).map(x => String(x.pagoId));
  const anclaQuery = Pago.findOne({ pagoId: abono.pagoId });
  if (session) anclaQuery.session(session);
  const ancla = await anclaQuery;
  if (!ancla?.fechaInicioPago) {
    const error = new Error("No se puede redistribuir el abono: no existe su cargo mensual de origen.");
    error.status = 409;
    throw error;
  }
  const query = Pago.find({
    idAlumno: abono.idAlumno,
    grupoId: abono.grupoId,
    activo: { $ne: false },
    fechaInicioPago: { $gte: ancla.fechaInicioPago },
    estatus: { $nin: ["Cancelado", "Inactivo"] },
    tipoPago: { $ne: "adelantado" },
  }).sort({ fechaInicioPago: 1, pagoId: 1 });
  if (session) query.session(session);
  const pagos = await query;
  const otrosQuery = Abono.find({
    idAlumno: abono.idAlumno,
    grupoId: abono.grupoId,
    activo: { $ne: false },
    abonoId: { $ne: abono.abonoId },
  }).lean();
  if (session) otrosQuery.session(session);
  const otros = await otrosQuery;
  let restante = Math.round((Number(abono.montoAbono) || 0) * 100);
  const aplicaciones = [];
  for (const periodo of pagos) {
    if (restante <= 0) continue;
    const aplicadoOtros = otros.reduce((sum, item) => {
      if (item.esquemaAplicacion === "periodos") {
        return sum + (item.aplicaciones || []).filter(x => String(x.pagoId) === String(periodo.pagoId))
          .reduce((n, x) => n + Math.round((Number(x.montoAplicado) || 0) * 100), 0);
      }
      return sum + (String(item.pagoId) === String(periodo.pagoId)
        ? Math.round((Number(item.montoAbono) || 0) * 100) : 0);
    }, 0);
    const descuento = String(periodo.pagoId) === String(abono.pagoId) && abono.esDescuento
      ? Math.max(Number(periodo.descuentoAplicado) || 0, Number(abono.descuentoPorcentaje) || 0)
      : Number(periodo.descuentoAplicado) || 0;
    const exigible = Math.round((Number(periodo.montoPago) || 0) * (1 - descuento / 100) * 100);
    if (periodo.estatus === "Pagado" && aplicadoOtros === 0 && !idsAnteriores.includes(String(periodo.pagoId))) continue;
    const pendiente = Math.max(0, exigible - aplicadoOtros);
    const monto = Math.min(restante, pendiente);
    if (monto > 0) {
      aplicaciones.push({ pagoId: periodo.pagoId, montoAplicado: monto / 100 });
      restante -= monto;
    }
  }
  abono.aplicaciones = aplicaciones;
  abono.saldoNoAplicado = restante / 100;
  await abono.save(session ? { session } : undefined);
  const ids = [...new Set([
    ...idsAnteriores,
    ...aplicaciones.map(x => String(x.pagoId)),
    ...(abono.esDescuento ? [String(abono.pagoId)] : []),
  ])];
  for (const id of ids) await recalcularPagoDesdeAbonos(id, { session });
  return { aplicaciones, saldoNoAplicado: restante / 100, pagosRecalculados: ids };
}

// Helper: encuentra o crea el Pago base
async function getOCrearPagoBase({ pagoId, idAlumno, grupoId, nombreAlumno, session }) {
  let pagoBase = await Pago.findOne({ pagoId }).session(session);
  if (pagoBase) return pagoBase;

  const pagoIdSinMes = crearPagoId(idAlumno, grupoId);
  pagoBase = await Pago.findOne({ pagoId: pagoIdSinMes }).session(session);
  if (pagoBase) return pagoBase;

  const inscripcion = await Inscripcion.findOne({
    idAlumno,
    grupoId,
    estatus: { $in: ["Activa", "activa", "ACTIVA"] },
  }).session(session);
  if (!inscripcion) return null;

  pagoBase = new Pago({
    pagoId: pagoIdSinMes,
    idAlumno,
    grupoId,
    nombreAlumno: nombreAlumno || inscripcion.nombreAlumno,
    nombreCurso: inscripcion.nombreCurso || "Curso",
    diaPago: inscripcion.diaPago || 1,
    montoPago: Number(inscripcion.montoMensualidad) || 0,
    fechaInicioPago: parseFechaCalendario(inscripcion.fechaInicioPago || fechaHoyCalendarioMexico()),
    activo: true,
    periodo: "Mes",
    estatus: "Pendiente",
    descuentoAplicado: 0,
    tipoPago: "normal",
  });
  await pagoBase.save({ session });
  console.log(`✅ Pago base creado automáticamente: ${pagoIdSinMes}`);
  return pagoBase;
}

// ============================================================
// POST / – REGISTRAR ABONO
// ============================================================
router.post("/", async (req, res) => {
  let session;
  try {
    const {
      pagoId,
      montoAbono,
      nombreAlumno,
      metodoAbono,
      fechaAbono: fechaAbonoRaw,
      idAlumno,
      grupoId,
      esDescuento = false,
      descuentoPorcentaje = 0,
      nuevoMontoMensual,
    } = req.body;

    if (
      !pagoId ||
      montoAbono === undefined ||
      montoAbono === null ||
      !Number.isFinite(Number(montoAbono)) ||
      Number(montoAbono) < 0 ||
      !idAlumno ||
      !grupoId
    ) {
      return res.status(400).json({ error: "Faltan datos obligatorios o monto inválido" });
    }

    const fechaAbono = parseFechaAbono(fechaAbonoRaw);
    if (!fechaAbono) return res.status(400).json({ error: "Fecha inválida" });
    const montoTotal = Number(montoAbono);
    const descuentoNumerico = descuentoPorcentaje === undefined || descuentoPorcentaje === null
      ? 0
      : Number(descuentoPorcentaje);
    if (typeof esDescuento !== "boolean") {
      return res.status(400).json({ error: "El indicador de descuento debe ser verdadero o falso." });
    }
    if (esDescuento && (!Number.isFinite(descuentoNumerico) || descuentoNumerico < 0 || descuentoNumerico > 100)) {
      return res.status(400).json({ error: "El descuento debe ser un número entre 0 y 100 por ciento." });
    }
    if (nuevoMontoMensual !== undefined && nuevoMontoMensual !== null &&
        (!Number.isFinite(Number(nuevoMontoMensual)) || Number(nuevoMontoMensual) <= 0)) {
      return res.status(400).json({ error: "La nueva mensualidad debe ser un número mayor que cero." });
    }
    session = await mongoose.startSession();
    let respuesta;

    await session.withTransaction(async () => {
      const abortar = (mensaje, status = 409) => {
        const error = new Error(mensaje);
        error.status = status;
        throw error;
      };

      const pagoBase = await getOCrearPagoBase({
        pagoId,
        idAlumno,
        grupoId,
        nombreAlumno,
        session,
      });
      if (!pagoBase) abortar("No se encontró inscripción activa para este alumno", 404);
      if (
        String(pagoBase.idAlumno || "") !== String(idAlumno) ||
        String(pagoBase.grupoId || "") !== String(grupoId)
      ) {
        abortar("El cargo seleccionado no corresponde al alumno y grupo indicados. No se registró ningún movimiento.", 409);
      }

          // CASO $0: condonación explícita del 100% para un cargo mensual normal.
      if (montoTotal === 0) {
        const pagoCero = await Pago.findOne({ pagoId }).session(session);
        if (!pagoCero) abortar("No se encontró el cargo mensual para registrar la condonación.", 404);
        if (pagoCero.activo === false || ["Cancelado", "Inactivo"].includes(pagoCero.estatus)) {
          abortar("El cargo está inactivo o cancelado. Revisa su conciliación antes de registrar un nuevo movimiento.");
        }
        if (String(pagoCero.estatus || "").toLowerCase() === "pagado") {
          abortar("El cargo ya está pagado. Para corregirlo, edita el abono existente; no registres otro movimiento.");
        }
        if (pagoCero.tipoPago === "adelantado") {
          abortar("No se puede modificar un anticipo mediante un abono de $0.");
        }

        const nuevoAbono = new Abono({
          abonoId: await generarId("abono"),
          pagoId,
          idAlumno,
          grupoId,
          nombreAlumno: nombreAlumno || pagoBase.nombreAlumno,
          montoAbono: 0,
          metodoAbono: metodoAbono || "Efectivo",
          fechaAbono,
          notas: "Mes sin pago (condonación del 100%)",
          esDescuento: true,
          descuentoPorcentaje: 100,
        });
        await nuevoAbono.save({ session });
        const recalculo = await recalcularPagoDesdeAbonos(pagoId, {
          preservarPagadoConDescuentoLegacy: true,
          session,
        });
        respuesta = {
          status: 201,
          body: {
            message: "Mes sin pago registrado como condonación del 100%.",
            abono: nuevoAbono,
            recalculo,
          },
        };
        return;
      }

      // REGISTRO AUTOMÁTICO: un movimiento, distribuido entre mensualidades abiertas.
      const pagoSeleccionado = await Pago.findOne({ pagoId }).session(session);
      if (!pagoSeleccionado) abortar("No se encontró el cargo mensual seleccionado.", 404);
      if (pagoSeleccionado.activo === false || ["Cancelado", "Inactivo"].includes(pagoSeleccionado.estatus)) {
        abortar("El cargo está inactivo o cancelado.");
      }

      const pagosAnterioresPendientes = await Pago.findOne({
        idAlumno,
        grupoId,
        activo: { $ne: false },
        fechaInicioPago: { $lt: pagoSeleccionado.fechaInicioPago },
        estatus: { $nin: ["Pagado", "Cancelado", "Inactivo"] },
        tipoPago: { $ne: "adelantado" },
      }).sort({ fechaInicioPago: 1 }).session(session);
      if (pagosAnterioresPendientes) {
        abortar(
          `Existe una mensualidad anterior pendiente (${pagosAnterioresPendientes.pagoId}). El abono debe comenzar por el periodo más antiguo sin cubrir.`,
          409
        );
      }

      const pagosPeriodo = await Pago.find({
        idAlumno,
        grupoId,
        activo: { $ne: false },
        fechaInicioPago: { $gte: pagoSeleccionado.fechaInicioPago },
        estatus: { $nin: ["Cancelado", "Inactivo"] },
        tipoPago: { $ne: "adelantado" },
      }).sort({ fechaInicioPago: 1, pagoId: 1 }).session(session);

      const abonosInscripcion = await Abono.find({
        idAlumno, grupoId, activo: { $ne: false },
      }).session(session).lean();

      let restanteCentavos = Math.round(montoTotal * 100);
      const aplicaciones = [];
      for (const periodo of pagosPeriodo) {
        if (restanteCentavos <= 0) break;
        if (periodo.estatus === "Pagado") continue;

        const abonosAplicados = abonosInscripcion.reduce((sum, abono) => {
          if (abono.esquemaAplicacion === "periodos") {
            return sum + (abono.aplicaciones || [])
              .filter(x => String(x.pagoId) === String(periodo.pagoId))
              .reduce((n, x) => n + Math.round((Number(x.montoAplicado) || 0) * 100), 0);
          }
          return sum + (String(abono.pagoId) === String(periodo.pagoId)
            ? Math.round((Number(abono.montoAbono) || 0) * 100) : 0);
        }, 0);

        const descuentoExistente = Math.max(Number(periodo.descuentoAplicado) || 0,
          String(periodo.pagoId) === String(pagoId) && esDescuento ? descuentoNumerico : 0);
        const exigibleCentavos = Math.round((Number(periodo.montoPago) || 0) *
          (1 - descuentoExistente / 100) * 100);
        const pendienteCentavos = Math.max(0, exigibleCentavos - abonosAplicados);
        if (pendienteCentavos <= 0) continue;

        const aplicadoCentavos = Math.min(restanteCentavos, pendienteCentavos);
        aplicaciones.push({ pagoId: periodo.pagoId, montoAplicado: aplicadoCentavos / 100 });
        restanteCentavos -= aplicadoCentavos;
      }

      const nuevoAbono = new Abono({
        abonoId: await generarId("abono"),
        pagoId,
        idAlumno,
        grupoId,
        nombreAlumno: nombreAlumno || pagoBase.nombreAlumno,
        montoAbono: montoTotal,
        metodoAbono: metodoAbono || "Efectivo",
        fechaAbono,
        numeroDeabono: "1",
        notas: aplicaciones.length
          ? "Abono distribuido automáticamente entre periodos mensuales"
          : "Abono recibido; importe pendiente de aplicación",
        esDescuento,
        descuentoPorcentaje: esDescuento ? descuentoNumerico : 0,
        esquemaAplicacion: "periodos",
        aplicaciones,
        saldoNoAplicado: restanteCentavos / 100,
      });
      await nuevoAbono.save({ session });

      const periodosARecalcular = new Set(aplicaciones.map(aplicacion => String(aplicacion.pagoId)));
      // El descuento pertenece al periodo de origen aunque el efectivo se
      // aplique por completo a mensualidades posteriores.
      if (esDescuento) periodosARecalcular.add(String(pagoId));
      for (const id of periodosARecalcular) {
        await recalcularPagoDesdeAbonos(id, { session });
      }

      let pagosFuturosActualizados = 0;
      let pagosConAbonosPendientesRevision = 0;
      if (nuevoMontoMensual && Number(nuevoMontoMensual) > 0) {
        const inscripcionActiva = await Inscripcion.findOne({
          idAlumno, grupoId, estatus: { $in: ["Activa", "activa", "ACTIVA"] },
        }).session(session);
        if (!inscripcionActiva) abortar("Solo se puede cambiar la mensualidad de una inscripción activa.");
        const match = String(pagoId).match(/-(\d{4})-(\d{2})$/);
        if (match) {
          let anioSig = Number(match[1]);
          let mesSig = Number(match[2]) + 1;
          if (mesSig > 12) { mesSig = 1; anioSig += 1; }
          const fechaInicioFuturos = new Date(Date.UTC(anioSig, mesSig - 1, 1));
          const abonosConAplicaciones = await Abono.find({
            idAlumno, grupoId, activo: { $ne: false },
          }).select("pagoId aplicaciones").session(session).lean();
          const pagosConAbonos = [...new Set(abonosConAplicaciones.flatMap(abono => [
            ...(abono.pagoId ? [String(abono.pagoId)] : []),
            ...(abono.aplicaciones || []).map(aplicacion => String(aplicacion.pagoId)),
          ]))];
          const pagosFuturos = await Pago.find({
            idAlumno, grupoId, fechaInicioPago: { $gte: fechaInicioFuturos },
            estatus: "Pendiente", activo: { $ne: false },
            pagoId: { $nin: pagosConAbonos },
          }).sort({ fechaInicioPago: 1 }).session(session);
          pagosConAbonosPendientesRevision = await Pago.countDocuments({
            idAlumno, grupoId, fechaInicioPago: { $gte: fechaInicioFuturos },
            activo: { $ne: false }, pagoId: { $in: pagosConAbonos },
          }).session(session);
          for (const futuro of pagosFuturos) {
            futuro.montoPago = Number(nuevoMontoMensual);
            futuro.descuentoAplicado = 0;
            futuro.notas = (futuro.notas || "") +
              ` [Tarifa actualizada desde ${anioSig}-${String(mesSig).padStart(2, "0")}]`;
            await futuro.save({ session });
            pagosFuturosActualizados += 1;
          }
          const tarifaAnterior = Number(inscripcionActiva.montoMensualidad) || 0;
          inscripcionActiva.montoMensualidad = Number(nuevoMontoMensual);
          inscripcionActiva.historialModificaciones = inscripcionActiva.historialModificaciones || [];
          inscripcionActiva.historialModificaciones.push({
            fecha: new Date(),
            usuario: req.user?.usuario || "admin",
            cambios: { montoMensualidad: {
              de: tarifaAnterior, a: Number(nuevoMontoMensual),
              razon: "Cambio de tarifa desde abono",
            } },
          });
          await inscripcionActiva.save({ session });
        }
      }

      respuesta = {
        status: 201,
        body: {
          message: "Abono registrado y distribuido automáticamente.",
          abono: nuevoAbono,
          aplicaciones,
          saldoNoAplicado: restanteCentavos / 100,
          pagosFuturosActualizados,
          pagosConAbonosPendientesRevision,
        },
      };
      return;
      // La distribución automática reemplaza el antiguo esquema de anticipos
      // con cargos de $0 y múltiples movimientos duplicados.
      abortar("No se pudo completar la distribución automática del abono.", 409);
    });

    cache.flushAll();
    return res.status(respuesta.status).json(respuesta.body);
  } catch (error) {
    console.error("❌ Error al registrar abono:", error);
    return res.status(error.status || 500).json({ error: error.message });
  } finally {
    if (session) await session.endSession();
  }
});

// ============================================================
// PUT /:abonoId – EDITAR ABONO
// ============================================================
router.put("/:abonoId", async (req, res) => {
  const session = await mongoose.startSession();
  let respuesta;
  try {
    await session.withTransaction(async () => {
      const { abonoId } = req.params;
      const { montoAbono, fechaAbono, metodoAbono, notas } = req.body || {};

      const abono = await Abono.findOne({ abonoId, activo: { $ne: false } }).session(session);
      if (!abono) {
        const error = new Error("Abono no encontrado");
        error.status = 404;
        throw error;
      }

      const pago = await Pago.findOne({ pagoId: abono.pagoId }).session(session);
      if (pago?.tipoPago === "adelantado") {
        const error = new Error(
          "La edición de abonos de anticipo requiere una conciliación específica. El movimiento se conservó sin cambios."
        );
        error.status = 409;
        throw error;
      }

      const cambios = {};
      if (montoAbono !== undefined) {
        const monto = Number(montoAbono);
        if (!Number.isFinite(monto) || monto < 0) {
          const error = new Error("Monto inválido");
          error.status = 400;
          throw error;
        }
        if (monto !== abono.montoAbono) {
          cambios.montoAbono = { old: abono.montoAbono, new: monto };
          abono.montoAbono = monto;
        }
      }

      if (fechaAbono !== undefined) {
        const fecha = parseFechaAbono(fechaAbono);
        if (!fecha || isNaN(fecha.getTime())) {
          const error = new Error("Fecha inválida");
          error.status = 400;
          throw error;
        }
        if (fecha.getTime() !== new Date(abono.fechaAbono).getTime()) {
          cambios.fechaAbono = { old: abono.fechaAbono, new: fecha };
          abono.fechaAbono = fecha;
        }
      }

      if (metodoAbono !== undefined) {
        const metodo = String(metodoAbono).trim() || "Efectivo";
        if (metodo !== abono.metodoAbono) {
          cambios.metodoAbono = { old: abono.metodoAbono, new: metodo };
          abono.metodoAbono = metodo;
        }
      }

      if (notas !== undefined) {
        const nuevasNotas = String(notas).trim();
        if (nuevasNotas !== abono.notas) {
          cambios.notas = { old: abono.notas, new: nuevasNotas };
          abono.notas = nuevasNotas;
        }
      }

      if (Object.keys(cambios).length === 0) {
        respuesta = { ok: true, message: "Sin cambios", abono };
        return;
      }

      if ((cambios.montoAbono || cambios.fechaAbono) && (
        !pago ||
        pago.activo === false ||
        ["Cancelado", "Inactivo"].includes(pago.estatus)
      )) {
        const error = new Error(
          "No se puede modificar el monto o la fecha de un abono asociado a un cargo inactivo o cancelado. Requiere conciliación administrativa."
        );
        error.status = 409;
        throw error;
      }

      abono.historialModificaciones = abono.historialModificaciones || [];
      abono.historialModificaciones.push({
        fecha: new Date(),
        usuario: req.user?.usuario || "admin",
        cambios,
      });
      await abono.save({ session });

      let recalculo = {
        ok: true,
        skipped: true,
        reason: "Solo cambiaron datos descriptivos; se conservó el estado contable.",
      };
      if (cambios.montoAbono && abono.esquemaAplicacion === "periodos") {
        recalculo = await redistribuirAbonoPorPeriodos(abono, { session });
      } else if (cambios.montoAbono) {
        recalculo = await recalcularPagoDesdeAbonos(abono.pagoId, { session });
      } else if (cambios.fechaAbono && abono.esquemaAplicacion === "periodos") {
        // Un solo movimiento puede cubrir varios cargos: al cambiar su fecha,
        // recalcular la fecha efectiva de pago de todos los periodos que cubre.
        const idsAplicados = [...new Set([
          ...(abono.aplicaciones || []).map(x => String(x.pagoId)),
          ...(abono.esDescuento ? [String(abono.pagoId)] : []),
        ])];
        const recalculos = [];
        for (const id of idsAplicados) {
          recalculos.push(await recalcularPagoDesdeAbonos(id, { session }));
        }
        recalculo = {
          ok: true,
          updatedPaymentDates: true,
          pagosRecalculados: idsAplicados,
          recalculos,
        };
      } else if (cambios.fechaAbono && pago?.estatus === "Pagado") {
        const abonosActivos = await Abono.find({
          pagoId: abono.pagoId,
          activo: { $ne: false },
        }).sort({ fechaAbono: -1 }).session(session).lean();
        if (abonosActivos.length) {
          pago.fechaPago = abonosActivos[0].fechaAbono;
          await pago.save({ session });
        }
        recalculo = {
          ok: true,
          updatedPaymentDate: true,
          fechaPago: pago.fechaPago || null,
        };
      }

      respuesta = {
        ok: true,
        message: "Abono actualizado con historial de modificaciones.",
        abono,
        recalculo,
      };
    });

    cache.flushAll();
    res.json(respuesta);
  } catch (error) {
    console.error("❌ Error al editar abono:", error);
    res.status(error.status || 500).json({ error: error.message });
  } finally {
    await session.endSession();
  }
});

// ============================================================
// DELETE /:abonoId — anulación auditada, sin borrar el movimiento original.
router.delete("/:abonoId", async (req, res) => {
  const session = await mongoose.startSession();
  let respuesta;
  try {
    await session.withTransaction(async () => {
      const { abonoId } = req.params;
      const abono = await Abono.findOne({ abonoId, activo: { $ne: false } }).session(session);
      if (!abono) {
        const error = new Error("Abono activo no encontrado");
        error.status = 404;
        throw error;
      }

      const pago = await Pago.findOne({ pagoId: abono.pagoId }).session(session);
      if (pago?.tipoPago === "adelantado") {
        const error = new Error(
          "La anulación de un abono de anticipo requiere una conciliación específica. El movimiento se conservó sin cambios."
        );
        error.status = 409;
        throw error;
      }
      if (!pago || pago.activo === false || ["Cancelado", "Inactivo"].includes(pago.estatus)) {
        const error = new Error(
          "No se puede anular un abono asociado a un cargo inactivo o cancelado. Requiere conciliación administrativa."
        );
        error.status = 409;
        throw error;
      }

      abono.activo = false;
      abono.fechaAnulacion = new Date();
      abono.usuarioAnulacion = req.user?.usuario || "admin";
      abono.motivoAnulacion = String(req.body?.motivo || "Anulación administrativa").trim();
      await abono.save({ session });

      const idsARecalcular = abono.esquemaAplicacion === "periodos"
        ? [...new Set([
            ...(abono.aplicaciones || []).map(x => String(x.pagoId)),
            ...(abono.esDescuento ? [String(abono.pagoId)] : []),
          ])]
        : [abono.pagoId];
      const recalculos = [];
      for (const id of idsARecalcular) {
        recalculos.push(await recalcularPagoDesdeAbonos(id, { session }));
      }
      respuesta = {
        ok: true,
        message: "Abono anulado. Se conservó el registro original y se recalcularon los periodos afectados.",
        abonoId,
        pagoId: abono.pagoId,
        recalculos,
      };
    });

    cache.flushAll();
    res.json(respuesta);
  } catch (error) {
    console.error("❌ Error al anular abono:", error);
    res.status(error.status || 500).json({ error: error.message });
  } finally {
    await session.endSession();
  }
});

// ============================================================
// GET /pago/:pagoId
// ============================================================
router.get("/pago/:pagoId", async (req, res) => {
  try {
    const { pagoId } = req.params;
    const abonos = await Abono.find({
      activo: { $ne: false },
      $or: [{ pagoId }, { "aplicaciones.pagoId": pagoId }],
    }).sort({ fechaAbono: -1 });
    res.json(abonos);
  } catch (error) {
    console.error("❌ Error al obtener abonos:", error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// GET /alumno/:idAlumno
// ============================================================
router.get("/alumno/:idAlumno", async (req, res) => {
  try {
    const { idAlumno } = req.params;
    const abonos = await Abono.find({ idAlumno, activo: { $ne: false } }).sort({ fechaAbono: -1 });
    res.json(abonos);
  } catch (error) {
    console.error("❌ Error al obtener abonos del alumno:", error);
    res.status(500).json({ error: error.message });
  }
});

export default router;