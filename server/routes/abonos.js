import express from "express";
import mongoose from "mongoose";
import { createHash } from "node:crypto";
import { requireRole } from "../middleware/auth.js";
import Abono from "../models/Abono.js";
import Pago from "../models/Pago.js";
import Inscripcion from "../models/Inscripcion.js";
import Alumno from "../models/Alumno.js";
import { generarId } from "../utils/generarId.js";
import { calcularImporteNetoPeriodo, generarVencimientosMensuales } from "../utils/distribuirAbono.js";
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

function respuestaAbonoRepetido(abono) {
  return {
    message: "La solicitud ya había sido procesada; se devuelve el movimiento original.",
    abono,
    aplicaciones: abono.aplicaciones || [],
    saldoNoAplicado: Number(abono.saldoNoAplicado) || 0,
    pagosFuturosActualizados: 0,
    pagosConAbonosPendientesRevision: 0,
    replayed: true,
  };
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
  const descuentosDeAplicaciones = abonos.reduce((maximo, abono) => {
    const aplicacionesDelCargo = (abono.aplicaciones || []).filter(
      aplicacion => String(aplicacion.pagoId) === String(pagoId)
    );
    return aplicacionesDelCargo.reduce((actual, aplicacion) => {
      const porcentaje = Math.min(Math.max(Number(aplicacion.descuentoPorcentaje) || 0, 0), 100);
      return Math.max(actual, porcentaje);
    }, maximo);
  }, 0);
  const descuentoDirecto = abonosDelCargo.reduce((maximo, abono) => {
    // Los movimientos nuevos aplican su descuento por periodo en aplicaciones[].
    // Solo los abonos históricos conservan el descuento directo sobre pagoId.
    if (!abono.esDescuento || abono.esquemaAplicacion === "periodos") return maximo;
    return Math.max(maximo, Math.min(Math.max(Number(abono.descuentoPorcentaje) || 0, 0), 100));
  }, 0);
  const descuentoAplicado = preservarEstadoHistorico
    ? Number(pago.descuentoAplicado) || 0
    : Math.max(descuentoDirecto, descuentosDeAplicaciones);
  const montoObjetivo = pago.montoPago * (1 - descuentoAplicado / 100);

  let nuevoEstatus = preservarEstadoHistorico ? pago.estatus : "Pendiente";
  let nuevaFechaPago = preservarEstadoHistorico ? pago.fechaPago : null;

  if (!preservarEstadoHistorico && tieneAbonos && totalAbonado >= montoObjetivo) {
    nuevoEstatus = "Pagado";
    const abonosQueCubrenEsteCargo = abonos.filter(abono =>
      abono.esquemaAplicacion === "periodos"
        ? (abono.aplicaciones || []).some(x => String(x.pagoId) === String(pagoId) &&
            (Number(x.montoAplicado) > 0 || Number(x.descuentoPorcentaje) > 0))
        : String(abono.pagoId) === String(pagoId)
    );
    const ultimo = [...abonosQueCubrenEsteCargo].sort(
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
/**
 * Crea solo los cargos futuros necesarios para aplicar el anticipo.
 * El límite de 120 periodos es una protección operativa; fechaFin siempre prevalece.
 * Nunca modifica cargos existentes ni transforma movimientos históricos.
 */
async function calcularAplicacionesAbono({
  idAlumno,
  grupoId,
  pagoAncla,
  montoCentavos,
  descuentoPorcentaje = 0,
  abonoIdExcluir = null,
  ignorarDescuentoPagoIds = [],
  periodosReabrir = [],
  session = null,
}) {
  const queryInscripcion = Inscripcion.findOne({ idAlumno, grupoId });
  if (session) queryInscripcion.session(session);
  const inscripcion = await queryInscripcion;
  const permiteCrearFuturos = Boolean(
    inscripcion && ["Activa", "activa", "ACTIVA"].includes(String(inscripcion.estatus))
  );
  const esBaja = ["Baja", "baja"].includes(String(inscripcion?.estatus));
  const fechaFin = parseFechaCalendario(
    esBaja ? (inscripcion?.fechaBaja || inscripcion?.fechaFin) : inscripcion?.fechaFin
  );

  const otrosQuery = Abono.find({
    idAlumno,
    grupoId,
    activo: { $ne: false },
    ...(abonoIdExcluir ? { abonoId: { $ne: abonoIdExcluir } } : {}),
  }).lean();
  if (session) otrosQuery.session(session);
  const otrosAbonos = await otrosQuery;

  let restante = Math.max(0, Math.round(Number(montoCentavos) || 0));
  const aplicaciones = [];
  const fechaAncla = parseFechaCalendario(pagoAncla.fechaInicioPago);
  if (!fechaAncla) {
    const error = new Error("El cargo de origen no tiene una fecha de periodo válida.");
    error.status = 409;
    throw error;
  }

  const diaPago = Math.min(Math.max(Number(inscripcion?.diaPago || pagoAncla.diaPago) || 1, 1), 31);
  const montoMensual = Number(inscripcion?.montoMensualidad || pagoAncla.montoPago) || 0;
  if (!(montoMensual > 0)) {
    const error = new Error("No se encontró una mensualidad válida para generar periodos futuros.");
    error.status = 409;
    throw error;
  }
  const vencimientos = generarVencimientosMensuales({
    fechaInicioPago: fechaAncla,
    diaPago,
    fechaFin,
    maxPeriodos: 120,
  });

  for (let offset = 0; offset < vencimientos.length && restante > 0; offset += 1) {
    const vencimientoPeriodo = vencimientos[offset];
    const anio = vencimientoPeriodo.getUTCFullYear();
    const mes = vencimientoPeriodo.getUTCMonth();

    const pagoIdPeriodo = offset === 0
      ? String(pagoAncla.pagoId)
      : crearPagoId(idAlumno, grupoId, `${anio}-${String(mes + 1).padStart(2, "0")}`);
    let periodoQuery = Pago.findOne({ pagoId: pagoIdPeriodo });
    if (session) periodoQuery.session(session);
    let periodo = await periodoQuery;

    if (!periodo && permiteCrearFuturos) {
      periodo = new Pago({
        pagoId: pagoIdPeriodo,
        idAlumno,
        grupoId,
        nombreAlumno: inscripcion.nombreAlumno || pagoAncla.nombreAlumno || idAlumno,
        nombreCurso: pagoAncla.nombreCurso || "Curso",
        diaPago,
        montoPago: montoMensual,
        fechaInicioPago: vencimientoPeriodo,
        activo: true,
        estatus: "Pendiente",
        fechaPago: null,
        descuentoAplicado: 0,
        tipoPago: "normal",
        periodo: "Mes",
        notas: "Generado para aplicar anticipo de mensualidades futuras",
      });
      await periodo.save(session ? { session } : undefined);
    }
    if (!periodo || periodo.activo === false || ["Cancelado", "Inactivo"].includes(periodo.estatus)) continue;

    const aplicadoOtros = otrosAbonos.reduce((sum, item) => {
      if (item.esquemaAplicacion === "periodos") {
        return sum + (item.aplicaciones || [])
          .filter(x => String(x.pagoId) === pagoIdPeriodo)
          .reduce((n, x) => n + Math.round((Number(x.montoAplicado) || 0) * 100), 0);
      }
      return sum + (String(item.pagoId) === pagoIdPeriodo
        ? Math.round((Number(item.montoAbono) || 0) * 100) : 0);
    }, 0);

    const descuentoOtros = otrosAbonos.reduce((maximo, item) => {
      const directo = String(item.pagoId) === pagoIdPeriodo && item.esDescuento
        ? Number(item.descuentoPorcentaje) || 0 : 0;
      const aplicado = (item.aplicaciones || [])
        .filter(x => String(x.pagoId) === pagoIdPeriodo)
        .reduce((m, x) => Math.max(m, Number(x.descuentoPorcentaje) || 0), 0);
      return Math.max(maximo, directo, aplicado);
    }, 0);
    const descuentoNuevo = Number(descuentoPorcentaje) || 0;
    const descuentoPeriodo = Math.min(100, Math.max(
      (ignorarDescuentoPagoIds.includes(pagoIdPeriodo) ? 0 : Number(periodo.descuentoAplicado) || 0),
      descuentoOtros,
      descuentoNuevo
    ));
    const exigible = Math.round(
      calcularImporteNetoPeriodo(Number(periodo.montoPago) || montoMensual, descuentoPeriodo) * 100
    );
    const pendiente = Math.max(0, exigible - aplicadoOtros);
    // Al editar un movimiento, sus propios periodos previamente cubiertos
    // deben reabrirse para redistribuir el nuevo importe desde el mes original.
    // Los periodos pagados por otros movimientos siguen protegidos.
    if (pendiente <= 0 || (
      periodo.estatus === "Pagado" && !periodosReabrir.includes(pagoIdPeriodo)
    )) continue;

    const montoAplicado = Math.min(restante, pendiente);
    aplicaciones.push({
      pagoId: pagoIdPeriodo,
      montoAplicado: montoAplicado / 100,
      // Preservar también descuentos ya asociados al periodo aunque este movimiento
      // solo esté aplicando crédito y no conceda un descuento nuevo.
      descuentoPorcentaje: descuentoPeriodo,
    });
    restante -= montoAplicado;
  }

  return { aplicaciones, saldoNoAplicado: restante / 100 };
}

// Recalcula la distribución de un abono editado y, si es necesario, crea los cargos futuros.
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

  const resultado = await calcularAplicacionesAbono({
    idAlumno: abono.idAlumno,
    grupoId: abono.grupoId,
    pagoAncla: ancla,
    montoCentavos: Math.round((Number(abono.montoAbono) || 0) * 100),
    descuentoPorcentaje: abono.esDescuento ? Number(abono.descuentoPorcentaje) || 0 : 0,
    abonoIdExcluir: abono.abonoId,
    ignorarDescuentoPagoIds: idsAnteriores,
    periodosReabrir: idsAnteriores,
    session,
  });
  abono.aplicaciones = resultado.aplicaciones;
  abono.saldoNoAplicado = resultado.saldoNoAplicado;
  await abono.save(session ? { session } : undefined);
  const ids = [...new Set([
    ...idsAnteriores,
    ...resultado.aplicaciones.map(x => String(x.pagoId)),
    ...(abono.esDescuento ? [String(abono.pagoId)] : []),
  ])];
  for (const id of ids) await recalcularPagoDesdeAbonos(id, { session });
  return { ...resultado, pagosRecalculados: ids };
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
  let idempotencyKey = "";
  let idempotencyScope = "";
  let requestFingerprint = "";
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

    idempotencyKey = String(req.get("Idempotency-Key") || req.body?.idempotencyKey || "").trim();
    if (idempotencyKey && !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
      return res.status(400).json({ error: "La clave Idempotency-Key no tiene un formato válido." });
    }
    if (req.body?.confirmarPosibleDuplicado !== undefined &&
        typeof req.body.confirmarPosibleDuplicado !== "boolean") {
      return res.status(400).json({ error: "La confirmación de posible duplicado debe ser verdadera o falsa." });
    }
    idempotencyScope = idempotencyKey
      ? `${String(req.user?.usuario || "admin")}:POST:/abonos`
      : "";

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
    if (montoTotal > 0 && esDescuento && descuentoNumerico === 100) {
      return res.status(400).json({
        error: "Una condonación del 100% se registra con un abono de $0; un movimiento positivo requiere un porcentaje menor al 100%.",
      });
    }
    if (nuevoMontoMensual !== undefined && nuevoMontoMensual !== null &&
        (!Number.isFinite(Number(nuevoMontoMensual)) || Number(nuevoMontoMensual) <= 0)) {
      return res.status(400).json({ error: "La nueva mensualidad debe ser un número mayor que cero." });
    }

    const huellaSolicitud = {
      pagoId: String(pagoId),
      montoAbono: montoTotal,
      nombreAlumno: String(nombreAlumno || ""),
      metodoAbono: String(metodoAbono || "Efectivo"),
      fechaAbono: fechaAbono.toISOString(),
      idAlumno: String(idAlumno),
      grupoId: String(grupoId),
      esDescuento,
      descuentoPorcentaje: esDescuento ? descuentoNumerico : 0,
      nuevoMontoMensual: nuevoMontoMensual === undefined || nuevoMontoMensual === null
        ? null : Number(nuevoMontoMensual),
    };
    requestFingerprint = createHash("sha256")
      .update(JSON.stringify(huellaSolicitud))
      .digest("hex");

    const abonoExistente = idempotencyKey
      ? await Abono.findOne({ idempotencyScope, idempotencyKey }).lean()
      : null;
    if (abonoExistente) {
      if (abonoExistente.requestFingerprint !== requestFingerprint) {
        return res.status(409).json({
          error: "La clave de esta solicitud ya se utilizó con datos diferentes. Cierra y vuelve a abrir el registro para iniciar una operación nueva.",
        });
      }
      cache.flushAll();
      return res.status(200).json(respuestaAbonoRepetido(abonoExistente));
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

      // Revalidar la clave dentro de la transacción: dos reintentos simultáneos
      // pueden haber superado juntos la consulta previa al inicio de sesión.
      const abonoConMismaClave = idempotencyKey
        ? await Abono.findOne({ idempotencyScope, idempotencyKey }).session(session).lean()
        : null;
      if (abonoConMismaClave) {
        if (abonoConMismaClave.requestFingerprint !== requestFingerprint) {
          abortar("La clave de esta solicitud ya se utilizó con datos diferentes.", 409);
        }
        respuesta = { status: 200, body: respuestaAbonoRepetido(abonoConMismaClave) };
        return;
      }

      // Escribe sobre el cargo dentro de la transacción para serializar dos
      // administradores que intenten registrar el mismo pago casi al mismo tiempo.
      await Pago.updateOne(
        { pagoId: pagoBase.pagoId },
        { $inc: { abonoLockVersion: 1 } },
        { session, timestamps: false }
      );

      const descuentoPersistido = montoTotal === 0 ? 100 : (esDescuento ? descuentoNumerico : 0);
      const esDescuentoPersistido = montoTotal === 0 || esDescuento;
      const posibleDuplicado = await Abono.findOne({
        pagoId: String(pagoId),
        idAlumno: String(idAlumno),
        grupoId: String(grupoId),
        montoAbono: montoTotal,
        metodoAbono: metodoAbono || "Efectivo",
        fechaAbono,
        esDescuento: esDescuentoPersistido,
        descuentoPorcentaje: descuentoPersistido,
        activo: { $ne: false },
        createdAt: { $gte: new Date(Date.now() - 120000) },
      }).sort({ createdAt: -1 }).session(session).lean();

      if (posibleDuplicado && req.body?.confirmarPosibleDuplicado !== true) {
        const error = new Error(
          `Se detectó un movimiento muy similar registrado hace poco (${posibleDuplicado.abonoId}). Verifica que no sea el mismo pago antes de continuar.`
        );
        error.status = 409;
        error.code = "POSSIBLE_DUPLICATE";
        error.possibleDuplicate = {
          abonoId: posibleDuplicado.abonoId,
          montoAbono: posibleDuplicado.montoAbono,
          metodoAbono: posibleDuplicado.metodoAbono,
          fechaAbono: posibleDuplicado.fechaAbono,
          createdAt: posibleDuplicado.createdAt,
        };
        throw error;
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
          ...(idempotencyKey ? { idempotencyScope, idempotencyKey, requestFingerprint } : {}),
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

      const resultadoDistribucion = await calcularAplicacionesAbono({
        idAlumno,
        grupoId,
        pagoAncla: pagoSeleccionado,
        montoCentavos: Math.round(montoTotal * 100),
        descuentoPorcentaje: esDescuento ? descuentoNumerico : 0,
        session,
      });
      const aplicaciones = resultadoDistribucion.aplicaciones;
      const restanteCentavos = Math.round(resultadoDistribucion.saldoNoAplicado * 100);

      const nuevoAbono = new Abono({
        abonoId: await generarId("abono"),
        ...(idempotencyKey ? { idempotencyScope, idempotencyKey, requestFingerprint } : {}),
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
    // Dos solicitudes concurrentes con la misma clave compiten en el índice único.
    // La perdedora recupera el movimiento confirmado por la ganadora.
    if (error?.code === 11000 && idempotencyKey) {
      const abonoExistente = await Abono.findOne({ idempotencyScope, idempotencyKey }).lean();
      if (abonoExistente) {
        if (abonoExistente.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({
            error: "La clave de esta solicitud ya se utilizó con datos diferentes.",
          });
        }
        cache.flushAll();
        return res.status(200).json(respuestaAbonoRepetido(abonoExistente));
      }
    }
    console.error("❌ Error al registrar abono:", error);
    return res.status(error.status || 500).json({
      error: error.message,
      ...(error.code ? { code: error.code } : {}),
      ...(error.possibleDuplicate ? { possibleDuplicate: error.possibleDuplicate } : {}),
    });
  } finally {
    if (session) await session.endSession();
  }
});

// ============================================================
// POST /:abonoId/aplicar-saldo – APLICAR CRÉDITO YA RECIBIDO
// No crea otro abono ni reconoce un segundo ingreso.
// ============================================================
router.post("/:abonoId/aplicar-saldo", async (req, res) => {
  let session;
  try {
    const abonoId = String(req.params.abonoId || "").trim();
    const idempotencyKey = String(req.get("Idempotency-Key") || "").trim();
    if (!/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
      return res.status(400).json({ error: "Falta una clave Idempotency-Key válida." });
    }

    const idempotencyScope = `${String(req.user?.usuario || "admin")}:POST:/abonos/${abonoId}/aplicar-saldo`;
    const requestFingerprint = createHash("sha256")
      .update(JSON.stringify({ abonoId, operation: "apply-existing-credit-v1" }))
      .digest("hex");

    session = await mongoose.startSession();
    let respuesta;

    await session.withTransaction(async () => {
      const abono = await Abono.findOne({
        abonoId,
        activo: { $ne: false },
      }).session(session);
      if (!abono) {
        const error = new Error("No se encontró un movimiento de abono activo para aplicar crédito.");
        error.status = 404;
        throw error;
      }

      const operaciones = abono.operacionesCredito || [];
      const operacionExistente = operaciones.find((operacion) =>
        operacion.idempotencyScope === idempotencyScope &&
        operacion.idempotencyKey === idempotencyKey
      );
      if (operacionExistente) {
        if (operacionExistente.requestFingerprint !== requestFingerprint) {
          const error = new Error("La clave ya se utilizó con otra operación.");
          error.status = 409;
          throw error;
        }
        respuesta = {
          ok: true,
          message: "La aplicación de crédito ya había sido procesada.",
          abonoId,
          aplicaciones: operacionExistente.aplicaciones || [],
          montoAplicado: Number(operacionExistente.montoAplicado) || 0,
          saldoNoAplicado: Number(operacionExistente.saldoNuevo) || 0,
          replayed: true,
        };
        return;
      }

      if (abono.esquemaAplicacion !== "periodos") {
        const error = new Error("Este movimiento histórico no tiene aplicaciones por periodo; requiere conciliación antes de usar su saldo.");
        error.status = 409;
        throw error;
      }

      const saldoAnteriorCentavos = Math.max(0, Math.round((Number(abono.saldoNoAplicado) || 0) * 100));
      if (saldoAnteriorCentavos <= 0) {
        const error = new Error("Este movimiento no tiene crédito disponible sin aplicar.");
        error.status = 409;
        throw error;
      }

      const pagoOrigen = await Pago.findOne({ pagoId: abono.pagoId }).session(session);
      if (!pagoOrigen?.fechaInicioPago || pagoOrigen.tipoPago === "adelantado") {
        const error = new Error("No se puede identificar un periodo mensual válido para aplicar este crédito.");
        error.status = 409;
        throw error;
      }

      const siguientePendiente = await Pago.findOne({
        idAlumno: abono.idAlumno,
        grupoId: abono.grupoId,
        fechaInicioPago: { $gte: pagoOrigen.fechaInicioPago },
        activo: { $ne: false },
        estatus: { $in: ["Pendiente", "Parcial"] },
        tipoPago: { $ne: "adelantado" },
      }).sort({ fechaInicioPago: 1 }).session(session);
      const pagoAncla = siguientePendiente || pagoOrigen;

      const resultado = await calcularAplicacionesAbono({
        idAlumno: abono.idAlumno,
        grupoId: abono.grupoId,
        pagoAncla,
        montoCentavos: saldoAnteriorCentavos,
        descuentoPorcentaje: 0,
        session,
      });
      const nuevasAplicaciones = resultado.aplicaciones || [];
      const montoAplicadoCentavos = Math.min(
        saldoAnteriorCentavos,
        nuevasAplicaciones.reduce(
          (total, aplicacion) => total + Math.round((Number(aplicacion.montoAplicado) || 0) * 100),
          0
        )
      );
      if (montoAplicadoCentavos <= 0) {
        const error = new Error("No hay mensualidades abiertas donde aplicar este crédito. El saldo permanece intacto.");
        error.status = 409;
        throw error;
      }

      const saldoNuevoCentavos = saldoAnteriorCentavos - montoAplicadoCentavos;
      const aplicacionesPorPago = new Map();
      for (const aplicacion of abono.aplicaciones || []) {
        const id = String(aplicacion.pagoId);
        aplicacionesPorPago.set(id, {
          pagoId: id,
          montoAplicado: Math.round((Number(aplicacion.montoAplicado) || 0) * 100),
          descuentoPorcentaje: Number(aplicacion.descuentoPorcentaje) || 0,
        });
      }
      for (const aplicacion of nuevasAplicaciones) {
        const id = String(aplicacion.pagoId);
        const existente = aplicacionesPorPago.get(id) || {
          pagoId: id,
          montoAplicado: 0,
          descuentoPorcentaje: 0,
        };
        existente.montoAplicado += Math.round((Number(aplicacion.montoAplicado) || 0) * 100);
        existente.descuentoPorcentaje = Math.max(
          existente.descuentoPorcentaje,
          Number(aplicacion.descuentoPorcentaje) || 0
        );
        aplicacionesPorPago.set(id, existente);
      }

      abono.aplicaciones = [...aplicacionesPorPago.values()].map((aplicacion) => ({
        ...aplicacion,
        montoAplicado: aplicacion.montoAplicado / 100,
      }));
      abono.saldoNoAplicado = saldoNuevoCentavos / 100;
      const usuario = req.user?.usuario || "admin";
      const fechaOperacion = new Date();
      const registroOperacion = {
        idempotencyScope,
        idempotencyKey,
        requestFingerprint,
        fecha: fechaOperacion,
        usuario,
        aplicaciones: nuevasAplicaciones,
        montoAplicado: montoAplicadoCentavos / 100,
        saldoAnterior: saldoAnteriorCentavos / 100,
        saldoNuevo: saldoNuevoCentavos / 100,
      };
      abono.operacionesCredito.push(registroOperacion);
      abono.historialModificaciones = abono.historialModificaciones || [];
      abono.historialModificaciones.push({
        fecha: fechaOperacion,
        usuario,
        cambios: {
          aplicacionCredito: {
            montoAplicado: montoAplicadoCentavos / 100,
            saldoAnterior: saldoAnteriorCentavos / 100,
            saldoNuevo: saldoNuevoCentavos / 100,
            aplicaciones: nuevasAplicaciones,
            nota: "Aplicación de crédito previamente recibido; no genera un ingreso nuevo.",
          },
        },
      });
      await abono.save({ session });

      const periodosRecalculados = [...new Set(nuevasAplicaciones.map((aplicacion) => String(aplicacion.pagoId)))];
      for (const pagoId of periodosRecalculados) {
        await recalcularPagoDesdeAbonos(pagoId, { session });
      }

      respuesta = {
        ok: true,
        message: "Crédito aplicado a mensualidades pendientes sin registrar un ingreso adicional.",
        abonoId,
        aplicaciones: nuevasAplicaciones,
        montoAplicado: montoAplicadoCentavos / 100,
        saldoNoAplicado: saldoNuevoCentavos / 100,
        replayed: false,
      };
    });

    cache.flushAll();
    return res.status(200).json(respuesta);
  } catch (error) {
    console.error("❌ Error al aplicar crédito existente:", error);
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
      const {
        montoAbono, fechaAbono, metodoAbono, notas,
        esDescuento, descuentoPorcentaje,
      } = req.body || {};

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

      if (esDescuento !== undefined && typeof esDescuento !== "boolean") {
        const error = new Error("El indicador de descuento debe ser verdadero o falso.");
        error.status = 400;
        throw error;
      }
      const nuevoEsDescuento = esDescuento === undefined ? Boolean(abono.esDescuento) : esDescuento;
      const nuevoPorcentaje = descuentoPorcentaje === undefined
        ? Number(abono.descuentoPorcentaje) || 0
        : Number(descuentoPorcentaje);
      if (!Number.isFinite(nuevoPorcentaje) || nuevoPorcentaje < 0 || nuevoPorcentaje > 100) {
        const error = new Error("El descuento debe ser un número entre 0 y 100 por ciento.");
        error.status = 400;
        throw error;
      }
      const montoFinal = montoAbono === undefined ? Number(abono.montoAbono) || 0 : Number(montoAbono);
      if (nuevoEsDescuento && montoFinal > 0 && (nuevoPorcentaje <= 0 || nuevoPorcentaje >= 100)) {
        const error = new Error("Para un abono positivo, el descuento debe estar entre 1 y 99 por ciento.");
        error.status = 400;
        throw error;
      }
      const porcentajeFinal = nuevoEsDescuento ? nuevoPorcentaje : 0;
      if (Boolean(abono.esDescuento) !== nuevoEsDescuento) {
        cambios.esDescuento = { old: Boolean(abono.esDescuento), new: nuevoEsDescuento };
        abono.esDescuento = nuevoEsDescuento;
      }
      if ((Number(abono.descuentoPorcentaje) || 0) !== porcentajeFinal) {
        cambios.descuentoPorcentaje = {
          old: Number(abono.descuentoPorcentaje) || 0,
          new: porcentajeFinal,
        };
        abono.descuentoPorcentaje = porcentajeFinal;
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
      const cambioContable = cambios.montoAbono || cambios.esDescuento || cambios.descuentoPorcentaje;
      if (cambioContable && abono.esquemaAplicacion === "periodos") {
        recalculo = await redistribuirAbonoPorPeriodos(abono, { session });
      } else if (cambioContable) {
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