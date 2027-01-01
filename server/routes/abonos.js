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
    pagoId,
    activo: { $ne: false },
  }).lean();
  if (session) abonosQuery.session(session);
  const abonos = await abonosQuery;
  const tieneAbonos = abonos.length > 0;
  const totalAbonado = abonos.reduce((s, a) => s + (Number(a.montoAbono) || 0), 0);
  // En datos históricos existen movimientos de $0 usados como marcadores de
  // "mes sin pago". Si todos los movimientos son cero y el cargo ya estaba
  // Pagado, conservar su estado y fecha históricos; no convertirlo en Parcial.
  const soloMarcadoresCeroHistoricos =
    tieneAbonos &&
    abonos.every((abono) => (Number(abono.montoAbono) || 0) === 0 && !abono.esDescuento) &&
    pago.estatus === "Pagado" &&
    Boolean(pago.fechaPago);
  const condonacionCeroHistorica =
    tieneAbonos &&
    pago.estatus === "Pagado" &&
    Boolean(pago.fechaPago) &&
    abonos.some((abono) =>
      (Number(abono.montoAbono) || 0) === 0 &&
      !abono.esDescuento &&
      /mes sin pago|abonado en \$0/i.test(String(abono.notas || ""))
    );
  const condonacionExplicitaTotal = abonos.some((abono) =>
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
    : abonos.reduce(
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
      mesesCubiertos = 1,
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
    const mesesSolicitados = Number(mesesCubiertos);
    if (!Number.isInteger(mesesSolicitados) || mesesSolicitados < 1 || mesesSolicitados > 24) {
      return res.status(400).json({ error: "Los meses cubiertos deben ser un entero entre 1 y 24." });
    }
    const meses = mesesSolicitados;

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

      const diaPago = pagoBase.diaPago || 1;
      const fechaInicio = parseFechaCalendario(pagoBase.fechaInicioPago);
      if (meses > 1 && !fechaInicio) {
        abortar("El cargo base no tiene una fecha de inicio válida para calcular el anticipo.", 400);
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

      // CASO NORMAL: 1 mes
      if (meses === 1) {
        const pagoMes = await Pago.findOne({ pagoId }).session(session);
        if (!pagoMes) abortar("No se encontró el cargo mensual para registrar el abono.", 404);
        if (pagoMes.activo === false || ["Cancelado", "Inactivo"].includes(pagoMes.estatus)) {
          abortar("El cargo está inactivo o cancelado. Revisa su conciliación antes de registrar un nuevo movimiento.");
        }
        if (String(pagoMes.estatus || "").toLowerCase() === "pagado") {
          abortar("El cargo ya está pagado. Para corregirlo, edita el abono existente; no registres otro movimiento.");
        }
        if (pagoMes.tipoPago === "adelantado") {
          abortar("Este cargo forma parte de un anticipo; requiere conciliación específica.");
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
          notas: `Abono para ${pagoId}`,
          esDescuento,
          descuentoPorcentaje: esDescuento ? descuentoNumerico : 0,
        });
        await nuevoAbono.save({ session });

        const recalculo = await recalcularPagoDesdeAbonos(pagoId, {
          preservarPagadoConDescuentoLegacy: true,
          session,
        });

        let pagosFuturosActualizados = 0;
        let pagosConAbonosPendientesRevision = 0;
        if (nuevoMontoMensual && Number(nuevoMontoMensual) > 0) {
          const nuevaTarifa = Number(nuevoMontoMensual);
          const inscripcionActiva = await Inscripcion.findOne({
            idAlumno,
            grupoId,
            estatus: { $in: ["Activa", "activa", "ACTIVA"] },
          }).session(session);
          if (!inscripcionActiva) {
            abortar("Solo se puede cambiar la mensualidad de una inscripción activa. Los registros históricos se conservaron sin cambios.");
          }
          const match = pagoId.match(/-(\d{4})-(\d{2})$/);

          if (match) {
            const anioAbono = parseInt(match[1]);
            const mesAbono = parseInt(match[2]);
            let anioSig = anioAbono;
            let mesSig = mesAbono + 1;
            if (mesSig > 12) {
              mesSig = 1;
              anioSig++;
            }

            const fechaInicioFuturos = new Date(Date.UTC(anioSig, mesSig - 1, 1));
            const pagosConAbonos = await Abono.distinct("pagoId", {
              idAlumno,
              grupoId,
              activo: { $ne: false },
            }).session(session);
            const pagosFuturos = await Pago.find({
              idAlumno,
              grupoId,
              fechaInicioPago: { $gte: fechaInicioFuturos },
              estatus: "Pendiente",
              activo: { $ne: false },
              pagoId: { $nin: pagosConAbonos },
            }).sort({ fechaInicioPago: 1 }).session(session);
            pagosConAbonosPendientesRevision = await Pago.countDocuments({
              idAlumno,
              grupoId,
              fechaInicioPago: { $gte: fechaInicioFuturos },
              activo: { $ne: false },
              pagoId: { $in: pagosConAbonos },
            }).session(session);

            pagosFuturosActualizados = pagosFuturos.length;
            for (const pagoFut of pagosFuturos) {
              const montoAnterior = pagoFut.montoPago;
              pagoFut.montoPago = nuevaTarifa;
              pagoFut.descuentoAplicado = 0;
              pagoFut.notas =
                (pagoFut.notas || "") +
                ` [Tarifa actualizada $${montoAnterior} → $${nuevaTarifa} desde ${anioSig}-${String(mesSig).padStart(2, "0")}]`;
              await pagoFut.save({ session });
            }

            if (inscripcionActiva.montoMensualidad !== nuevaTarifa) {
              const tarifaAnterior = inscripcionActiva.montoMensualidad;
              inscripcionActiva.montoMensualidad = nuevaTarifa;
              inscripcionActiva.historialModificaciones =
                inscripcionActiva.historialModificaciones || [];
              inscripcionActiva.historialModificaciones.push({
                fecha: new Date(),
                usuario: req.user?.usuario || "admin",
                cambios: {
                  montoMensualidad: {
                    de: tarifaAnterior,
                    a: nuevaTarifa,
                    razon: "Cambio de tarifa desde abono",
                  },
                },
              });
              await inscripcionActiva.save({ session });
            }
          }
        }

        respuesta = {
          status: 201,
          body: {
            message: "Abono registrado",
            abonos: [nuevoAbono],
            recalculo,
            pagosFuturosActualizados,
            pagosConAbonosPendientesRevision,
          },
        };
        return;
      }

      // CASO ANTICIPO
      const pagoPrimerMes = await Pago.findOne({ pagoId }).session(session);
      if (!pagoPrimerMes) abortar("No se encontró el pago del primer mes del anticipo", 404);
      if (pagoPrimerMes.activo === false || ["Cancelado", "Inactivo"].includes(pagoPrimerMes.estatus)) {
        abortar("El primer cargo del anticipo está inactivo o cancelado.");
      }
      if (pagoPrimerMes.tipoPago === "adelantado" || String(pagoPrimerMes.estatus || "").toLowerCase() !== "pendiente") {
        abortar("El primer periodo no está pendiente; revisa su estado antes de registrar un anticipo.");
      }
      const abonosPrimerMes = await Abono.exists({
        pagoId,
        activo: { $ne: false },
      }).session(session);
      if (abonosPrimerMes) {
        abortar("El primer mes ya tiene abonos. Registra el movimiento como abono normal, no como anticipo.");
      }

      // Prevalidar todos los meses antes de crear el primer abono para evitar anticipos parciales.
      for (let i = 1; i < meses; i++) {
        const mesIndexTotal = fechaInicio.getUTCMonth() + i;
        const anioMes = fechaInicio.getUTCFullYear() + Math.floor(mesIndexTotal / 12);
        const mesIndex = mesIndexTotal % 12;
        const ultimoDia = new Date(Date.UTC(anioMes, mesIndex + 1, 0)).getUTCDate();
        const diaReal = Math.min(diaPago, ultimoDia);
        const mes = new Date(Date.UTC(anioMes, mesIndex, diaReal));
        const mesStr = `${mes.getUTCFullYear()}-${String(mes.getUTCMonth() + 1).padStart(2, "0")}`;
        const pagoIdMes = crearPagoId(idAlumno, grupoId, mesStr);
        const pagoExistente = await Pago.findOne({ pagoId: pagoIdMes }).session(session);
        if (pagoExistente && (pagoExistente.activo === false || ["Cancelado", "Inactivo"].includes(pagoExistente.estatus))) {
          abortar(`El cargo del periodo ${mesStr} está inactivo o cancelado. No se registró ningún movimiento.`);
        }
        if (pagoExistente && (
          pagoExistente.tipoPago === "adelantado" ||
          String(pagoExistente.estatus || "").toLowerCase() !== "pendiente"
        )) {
          abortar(`El periodo ${mesStr} no está pendiente; no se registró ningún movimiento.`);
        }
        const abonoExistente = await Abono.exists({
          pagoId: pagoIdMes,
          activo: { $ne: false },
        }).session(session);
        if (abonoExistente) {
          abortar(`El periodo ${mesStr} ya tiene abonos. No se puede cubrir mediante anticipo.`);
        }
      }

      const abonoPrimero = new Abono({
        abonoId: await generarId("abono"),
        pagoId,
        idAlumno,
        grupoId,
        nombreAlumno: nombreAlumno || pagoBase.nombreAlumno,
        montoAbono: montoTotal,
        metodoAbono: metodoAbono || "Efectivo",
        fechaAbono,
        numeroDeabono: "1",
        notas: `Anticipo por ${meses} meses (1/${meses})`,
        mesesCubiertos: meses,
        esDescuento,
        descuentoPorcentaje: esDescuento ? descuentoNumerico : 0,
      });
      await abonoPrimero.save({ session });

      pagoPrimerMes.montoPago = montoTotal;
      pagoPrimerMes.estatus = "Pagado";
      pagoPrimerMes.fechaPago = fechaAbono;
      pagoPrimerMes.tipoPago = "adelantado";
      pagoPrimerMes.notas = `Anticipo ${meses} meses – mes 1 de ${meses}`;
      await pagoPrimerMes.save({ session });

      const abonosCreados = [abonoPrimero];
      for (let i = 1; i < meses; i++) {
        const mesIndexTotal = fechaInicio.getUTCMonth() + i;
        const anioMes = fechaInicio.getUTCFullYear() + Math.floor(mesIndexTotal / 12);
        const mesIndex = mesIndexTotal % 12;
        const ultimoDia = new Date(Date.UTC(anioMes, mesIndex + 1, 0)).getUTCDate();
        const diaReal = Math.min(diaPago, ultimoDia);
        const mes = new Date(Date.UTC(anioMes, mesIndex, diaReal));
        const mesStr = `${mes.getUTCFullYear()}-${String(mes.getUTCMonth() + 1).padStart(2, "0")}`;
        const pagoIdMes = crearPagoId(idAlumno, grupoId, mesStr);

        let pagoMes = await Pago.findOne({ pagoId: pagoIdMes }).session(session);
        if (!pagoMes) {
          pagoMes = new Pago({
            pagoId: pagoIdMes,
            idAlumno,
            grupoId,
            nombreAlumno: nombreAlumno || pagoBase.nombreAlumno,
            nombreCurso: pagoBase.nombreCurso,
            diaPago,
            montoPago: 0,
            fechaInicioPago: mes,
            activo: true,
            periodo: "Mes",
            estatus: "Pagado",
            tipoPago: "adelantado",
            fechaPago: fechaAbono,
            notas: `Cubierto por anticipo – mes ${i + 1} de ${meses}`,
          });
        } else {
          pagoMes.montoPago = 0;
          pagoMes.estatus = "Pagado";
          pagoMes.tipoPago = "adelantado";
          pagoMes.fechaPago = fechaAbono;
          pagoMes.notas = `Cubierto por anticipo – mes ${i + 1} de ${meses}`;
        }
        await pagoMes.save({ session });
      }

      respuesta = {
        status: 201,
        body: {
          message: `Anticipo registrado. ${meses} meses cubiertos.`,
          abonos: abonosCreados,
        },
      };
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
      if (cambios.montoAbono) {
        recalculo = await recalcularPagoDesdeAbonos(abono.pagoId, { session });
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

      const recalculo = await recalcularPagoDesdeAbonos(abono.pagoId, { session });
      respuesta = {
        ok: true,
        message: "Abono anulado. Se conservó el registro original y se recalculó el cargo.",
        abonoId,
        pagoId: abono.pagoId,
        recalculo,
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
    const abonos = await Abono.find({ pagoId, activo: { $ne: false } }).sort({ fechaAbono: -1 });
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