import express from "express";
import { requireRole } from "../middleware/auth.js";
import Pago from "../models/Pago.js";
import Inscripcion from "../models/Inscripcion.js";
import Abono from "../models/Abono.js";
import Grupo from "../models/Grupo.js";
import { crearPagoId } from "../utils/pagos.js";
import cache from "../utils/cache.js";
import { parseFechaCalendario, fechaCalendarioConDia, fechaHoyCalendarioMexico } from "../utils/fechasCalendario.js";
import { calcularResumenCargo } from "../utils/resumenCargo.js";
import { calcularTotalesCobranza } from "../utils/totalesCobranza.js";
import { ESTADOS_INSCRIPCION_CERRADA } from "../utils/estadosInscripcion.js";
import { obtenerInscripcionesConCreditoNoDistribuido } from "../utils/creditosPendientesRevision.js";

const router = express.Router();

// Datos financieros y operaciones administrativas: acceso exclusivo de administradores.
router.use(requireRole("admin"));

// ============================================================
// SINCRONIZACIÓN BÁSICA (se mantiene por compatibilidad)
// ============================================================
export async function sincronizarPagosDesdeInscripciones({ session = null } = {}) {
  // Las operaciones de una transacción MongoDB deben ejecutarse en secuencia;
  // Promise.all con el mismo ClientSession no está soportado.
  const fechaHoy = parseFechaCalendario(fechaHoyCalendarioMexico());
  const inscripcionesActivas = await Inscripcion.find({
    estatus: { $in: ["Activa", "activa", "ACTIVA"] },
  }).session(session).lean();
  const inscripcionesCerradas = await Inscripcion.find({
    estatus: { $in: ESTADOS_INSCRIPCION_CERRADA },
  }).session(session).lean();

  // Reconciliar cargos futuros de inscripciones cerradas, sin tocar movimientos con abonos.
  const idsAlumnosCerrados = [...new Set(
    inscripcionesCerradas.map((inscripcion) => inscripcion.idAlumno).filter(Boolean)
  )];
  const abonosCerrados = idsAlumnosCerrados.length
    ? await Abono.find({
        idAlumno: { $in: idsAlumnosCerrados },
        activo: { $ne: false },
      }).select("idAlumno grupoId pagoId aplicaciones esquemaAplicacion montoAbono saldoNoAplicado activo").session(session).lean()
    : [];

  // Los excedentes históricos sin aplicaciones explícitas pueden representar anticipos.
  // No cancelar cargos futuros de esa inscripción hasta distribuir/conciliar ese crédito.
  const filtrosPagosCerrados = inscripcionesCerradas.map((inscripcion) => ({
    idAlumno: String(inscripcion.idAlumno || "").trim(),
    grupoId: String(inscripcion.grupoId || inscripcion.GrupoId || "").trim(),
  })).filter((filtro) => filtro.idAlumno && filtro.grupoId);
  const pagosCerrados = filtrosPagosCerrados.length
    ? await Pago.find({ $or: filtrosPagosCerrados })
        .select("pagoId idAlumno grupoId montoPago descuentoAplicado tipoPago saldoAFavor")
        .session(session).lean()
    : [];
  const inscripcionesConCreditoNoDistribuido = obtenerInscripcionesConCreditoNoDistribuido({
    abonos: abonosCerrados,
    pagos: pagosCerrados,
  });

  const abonosPorInscripcion = new Map();
  for (const abono of abonosCerrados) {
    const clave = String(abono.idAlumno) + "|" + String(abono.grupoId);
    if (!abonosPorInscripcion.has(clave)) abonosPorInscripcion.set(clave, new Set());
    if (abono.pagoId) abonosPorInscripcion.get(clave).add(String(abono.pagoId));
    for (const aplicacion of abono.aplicaciones || []) {
      if (aplicacion?.pagoId) abonosPorInscripcion.get(clave).add(String(aplicacion.pagoId));
    }
  }

  const cancelaciones = [];
  const fechaCancelacion = new Date();
  for (const inscripcion of inscripcionesCerradas) {
    const fechaCorte = parseFechaCalendario(
      inscripcion.fechaBaja || inscripcion.fechaFin
    );
    const idAlumno = String(inscripcion.idAlumno || "").trim();
    const grupoId = String(inscripcion.grupoId || inscripcion.GrupoId || "").trim();
    if (!fechaCorte || !idAlumno || !grupoId) continue;

    const clave = idAlumno + "|" + grupoId;
    if (inscripcionesConCreditoNoDistribuido.has(clave)) {
      console.warn("⚠️ Se conservan cargos futuros de " + clave + " para revisión: existe un anticipo histórico no distribuido.");
      continue;
    }
    const pagosConAbonos = [...(abonosPorInscripcion.get(clave) || new Set())];
    cancelaciones.push({
      updateMany: {
        filter: {
          idAlumno,
          grupoId,
          activo: { $ne: false },
          estatus: "Pendiente",
          fechaInicioPago: { $gt: fechaCorte },
          pagoId: { $nin: pagosConAbonos },
        },
        update: {
          $set: {
            activo: false,
            estatus: "Cancelado",
            fechaBaja: fechaCancelacion,
          },
        },
      },
    });
  }

  let cargosCancelados = 0;
  if (cancelaciones.length) {
    const resultadoCancelaciones = await Pago.bulkWrite(cancelaciones, { ordered: false, ...(session ? { session } : {}) });
    cargosCancelados = resultadoCancelaciones.modifiedCount || 0;
  }

  if (!inscripcionesActivas.length) {
    return {
      inscripciones: 0,
      cargosNuevos: 0,
      cargosCancelados,
      inscripcionesConCreditoPendienteRevision: inscripcionesConCreditoNoDistribuido.size,
    };
  }

  const grupos = await Grupo.find().session(session).lean();
  const gruposMap = new Map();
  for (const grupo of grupos) {
    const id = String(grupo.IdGrupo || grupo.idGrupo || "").trim();
    if (id) gruposMap.set(id.toUpperCase(), grupo);
  }

  // Horizonte rodante: desde el inicio de cada inscripción hasta el mes actual + 12.
  // Los cargos existentes nunca se reescriben; los nuevos nacen Pendientes.
  const limiteSuperior = new Date(Date.UTC(
    fechaHoy.getUTCFullYear(),
    fechaHoy.getUTCMonth() + 12,
    1
  ));
  const bulkOps = [];

  for (const inscripcion of inscripcionesActivas) {
    const idAlumno = String(inscripcion.idAlumno || "").trim();
    const grupoId = String(inscripcion.grupoId || inscripcion.GrupoId || "").trim();
    if (!idAlumno || !grupoId) continue;

    const fechaBase = parseFechaCalendario(
      inscripcion.fechaInicioPago || inscripcion.fechaInscripcion || fechaHoyCalendarioMexico()
    );
    if (!fechaBase) continue;

    const grupo = gruposMap.get(grupoId.toUpperCase());
    const monto = Number(inscripcion.montoMensualidad) > 0
      ? Number(inscripcion.montoMensualidad)
      : Number(grupo?.precioMensualidad || 0);
    if (!(monto > 0)) continue;

    const diaPago = Math.min(Math.max(Number(inscripcion.diaPago) || 5, 1), 31);
    let cursor = new Date(Date.UTC(
      fechaBase.getUTCFullYear(),
      fechaBase.getUTCMonth(),
      1
    ));

    while (cursor <= limiteSuperior) {
      const anio = cursor.getUTCFullYear();
      const mes = cursor.getUTCMonth();
      const ultimoDia = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
      const diaReal = Math.min(diaPago, ultimoDia);
      const vencimiento = new Date(Date.UTC(anio, mes, diaReal));
      const mesStr = String(mes + 1).padStart(2, "0");
      const pagoId = crearPagoId(idAlumno, grupoId, anio + "-" + mesStr);

      bulkOps.push({
        updateOne: {
          filter: { pagoId },
          update: {
            $setOnInsert: {
              pagoId,
              idAlumno,
              nombreAlumno: inscripcion.nombreAlumno || idAlumno,
              grupoId,
              nombreCurso: grupo?.nombreCurso || "Curso",
              diaPago,
              fechaInicioPago: vencimiento,
              activo: true,
              fechaBaja: null,
              estatus: "Pendiente",
              montoPago: monto,
              fechaPago: null,
              descuentoAplicado: 0,
              tipoPago: "normal",
              periodo: "Mes",
              notas: "Generado automáticamente para inscripción activa",
            },
          },
          upsert: true,
        },
      });

      cursor = new Date(Date.UTC(anio, mes + 1, 1));
    }
  }

  let cargosNuevos = 0;
  if (bulkOps.length) {
    try {
      const resultado = await Pago.bulkWrite(bulkOps, { ordered: false, ...(session ? { session } : {}) });
      cargosNuevos = resultado.upsertedCount || 0;
    } catch (error) {
      if (session) throw error;
      const errores = error.writeErrors || [];
      const soloDuplicados = errores.length > 0 && errores.every((item) => item.code === 11000);
      if (!soloDuplicados && error.code !== 11000) throw error;
      console.warn("⚠️ Sincronización concurrente: algunos cargos ya existían; se conservan.");
    }
  }

  console.log(
    "✅ Sincronización mensual: " + cargosNuevos +
    " cargos nuevos, " + cargosCancelados + " cargos futuros cancelados; " +
    inscripcionesActivas.length + " inscripciones activas revisadas."
  );
  return {
    inscripciones: inscripcionesActivas.length,
    cargosNuevos,
    cargosCancelados,
    inscripcionesConCreditoPendienteRevision: inscripcionesConCreditoNoDistribuido.size,
  };
}

// ============================================================
// GET /lista-completa
// CAMBIO CLAVE: usa `pago.estatus` como fuente de verdad.
// ============================================================
router.get("/lista-completa", async (req, res) => {
  try {
    const {
      mes,
      anio,
      vista = "control",
      busqueda = "",
      page = 1,
      limit = 50,
      criterioFechaPagados = "real",
    } = req.query;

    const busquedaTexto = String(busqueda || "").trim().slice(0, 100);
    const busquedaEscapada = busquedaTexto.replace(/[.*+?^\u0024{}()|[\]\\]/g, caracter => "\\" + caracter);
    const pageNum = Math.max(1, Number.parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 50));
    const skip = (pageNum - 1) * limitNum;
    const cacheKey = ["pagos", mes, anio, vista, busquedaTexto, pageNum, limitNum, criterioFechaPagados].join("-");
    const cachedData = cache.get(cacheKey);
    if (cachedData) return res.json(cachedData);

    const matchBase = {
      activo: { $ne: false },
      pagoId: { $regex: /-\d{4}-\d{2}$/ },
    };
    if (busquedaTexto) {
      matchBase.nombreAlumno = { $regex: busquedaEscapada, $options: "i" };
    }

    const pagos = await Pago.aggregate([
      { $match: matchBase },
      {
        $lookup: {
          from: "abonos",
          let: { idDelPago: "$pagoId" },
          pipeline: [
            {
              $match: {
                activo: { $ne: false },
                $expr: {
                  $or: [
                    { $eq: ["$pagoId", "$$idDelPago"] },
                    { $in: ["$$idDelPago", { $ifNull: ["$aplicaciones.pagoId", []] }] },
                  ],
                },
              },
            },
            {
              $addFields: {
                montoAplicadoPeriodo: {
                  $cond: [
                    { $eq: ["$esquemaAplicacion", "periodos"] },
                    {
                      $sum: {
                        $map: {
                          input: {
                            $filter: {
                              input: { $ifNull: ["$aplicaciones", []] },
                              as: "aplicacion",
                              cond: { $eq: ["$$aplicacion.pagoId", "$$idDelPago"] },
                            },
                          },
                          as: "aplicacion",
                          in: "$$aplicacion.montoAplicado",
                        },
                      },
                    },
                    { $cond: [{ $eq: ["$pagoId", "$$idDelPago"] }, "$montoAbono", 0] },
                  ],
                },
              },
            },
            { $sort: { fechaAbono: 1 } },
          ],
          as: "historialAbonos",
        },
      },
    ]);

    // Agrupar por alumno+grupo
    const alumnosMap = new Map();
    for (const pago of pagos) {
      const key = `${pago.idAlumno}-${pago.grupoId}`;
      if (!alumnosMap.has(key)) {
        alumnosMap.set(key, {
          idAlumno: pago.idAlumno,
          grupoId: pago.grupoId,
          nombreAlumno: pago.nombreAlumno,
          nombreCurso: pago.nombreCurso,
          pagos: [],
          historialAbonos: [],
          activo: true,
          fechaBaja: null,
        });
      }
      const alum = alumnosMap.get(key);
      alum.pagos.push(pago);
      alum.historialAbonos = alum.historialAbonos.concat(
        pago.historialAbonos || []
      );
    }

    const hoy = parseFechaCalendario(fechaHoyCalendarioMexico());
    const mesActual = mes ? parseInt(mes) : hoy.getUTCMonth() + 1;
    const anioActual = anio ? parseInt(anio) : hoy.getUTCFullYear();
    const totalMesesHoy = anioActual * 12 + mesActual - 1;

    const resultadoCompleto = [];

    for (const [key, alum] of alumnosMap) {
      const pagosOrdenados = alum.pagos.sort(
        (a, b) =>
          new Date(a.fechaInicioPago).getTime() -
          new Date(b.fechaInicioPago).getTime()
      );

      const periodosMensuales = pagosOrdenados.map((pago) => {
        const fechaVencimiento = parseFechaCalendario(pago.fechaInicioPago);

        const abonosDelPago = pago.historialAbonos || [];
        const totalAbonado = abonosDelPago.reduce(
          (sum, a) => sum + (Number(a.montoAplicadoPeriodo ?? a.montoAbono) || 0),
          0
        );

        const descuentoRegistradoEnAbonos = abonosDelPago.reduce((maximo, abono) => {
          // El descuento se registra en el periodo de origen, no se replica en meses cubiertos.
          if (String(abono.pagoId) !== String(pago.pagoId) || !abono.esDescuento) return maximo;
          const porcentaje = Number(abono.descuentoPorcentaje) || 0;
          return Math.max(maximo, Math.min(100, Math.max(0, porcentaje)));
        }, 0);
        const descuentoAplicado = Math.max(
          Number(pago.descuentoAplicado) || 0,
          descuentoRegistradoEnAbonos
        );
        const resumenCargo = calcularResumenCargo({
          montoPago: pago.montoPago,
          descuentoAplicado,
          totalAbonado,
          estatus: pago.estatus,
          tipoPago: pago.tipoPago,
        });
        const { montoOriginal, monto, pagado, saldo, status } = resumenCargo;

        return {
          clave: `${fechaVencimiento.getUTCFullYear()}-${String(
            fechaVencimiento.getUTCMonth() + 1
          ).padStart(2, "0")}`,
          nombreMes: new Intl.DateTimeFormat("es-ES", {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          }).format(fechaVencimiento),
          vencimiento: fechaVencimiento.toISOString(),
          monto,
          montoOriginal,
          descuentoAplicado,
          pagado,
          saldo,
          status,
          pagoId: pago.pagoId,
          // Distingue cargos sin movimientos de cargos condonados mediante un abono de $0.
          tieneAbonosRegistrados: abonosDelPago.length > 0,
          tipoPago: pago.tipoPago || "normal",
          // Movimientos reales que aplicaron dinero a este periodo.
          // montoAbono conserva el importe recibido; montoAplicadoPeriodo
          // indica solo la parte asignada a esta mensualidad.
          abonosAplicados: abonosDelPago
            .filter(abono => Number(abono.montoAplicadoPeriodo) > 0)
            .map(abono => ({
              abonoId: abono.abonoId,
              pagoId: abono.pagoId,
              idAlumno: abono.idAlumno,
              grupoId: abono.grupoId,
              nombreAlumno: abono.nombreAlumno,
              montoAbono: abono.montoAbono,
              montoAplicadoPeriodo: abono.montoAplicadoPeriodo,
              fechaAbono: abono.fechaAbono,
              metodoAbono: abono.metodoAbono,
              notas: abono.notas,
              esquemaAplicacion: abono.esquemaAplicacion,
            })),
          metodoAbono:
            abonosDelPago.length > 0
              ? abonosDelPago[abonosDelPago.length - 1].metodoAbono
              : null,
          fechaPagoReal:
            abonosDelPago.length > 0
              ? abonosDelPago[abonosDelPago.length - 1].fechaAbono
              : pago.fechaPago || null,
        };
      });

      const tienePendientesPasados = periodosMensuales.some((m) => {
        const v = new Date(m.vencimiento);
        return (
          v.getUTCFullYear() * 12 + v.getUTCMonth() <= totalMesesHoy &&
          m.status !== "Pagado"
        );
      });
      const tieneProximosFuturos = periodosMensuales.some((m) => {
        const v = new Date(m.vencimiento);
        return (
          v.getUTCFullYear() * 12 + v.getUTCMonth() > totalMesesHoy &&
          m.status !== "Pagado"
        );
      });

      let incluir = false;
      if (vista === "control") {
        incluir = alum.activo !== false && tienePendientesPasados;
      } else if (vista === "registro") {
        incluir =
          periodosMensuales.some((m) => m.status === "Pagado") ||
          (!alum.activo && alum.historialAbonos.length > 0);
      } else if (vista === "proximos") {
        incluir = alum.activo !== false && tieneProximosFuturos;
      }

      if (!incluir) continue;

      const historialAbonosUnicos = Array.from(
        new Map(
          alum.historialAbonos.map(abono => [
            abono.abonoId || `${abono.pagoId}-${new Date(abono.fechaAbono).getTime()}-${abono.montoAbono}`,
            abono,
          ])
        ).values()
      ).sort((a, b) => new Date(a.fechaAbono).getTime() - new Date(b.fechaAbono).getTime());

      const totalMonto = periodosMensuales.reduce((sum, m) => sum + m.monto, 0);
      const totalPagado = periodosMensuales.reduce(
        (sum, m) => sum + m.pagado,
        0
      );
      const saldoTotal = Math.max(0, totalMonto - totalPagado);
      const statusGeneral =
        saldoTotal === 0 ? "Pagado" : totalPagado > 0 ? "Parcial" : "Pendiente";

      const mesActualObj =
        periodosMensuales.find((m) => {
          const v = new Date(m.vencimiento);
            return (
            v.getUTCMonth() === mesActual - 1 && v.getUTCFullYear() === anioActual
          );
        }) ||
        periodosMensuales.find((m) => m.status !== "Pagado") ||
        periodosMensuales[0];

      resultadoCompleto.push({
        id: key,
        idAlumno: alum.idAlumno,
        grupoId: alum.grupoId,
        nombreAlumno: alum.nombreAlumno,
        nombreCurso: alum.nombreCurso,
        montoTotal: totalMonto,
        montoPagado: totalPagado,
        saldo: saldoTotal,
        status: statusGeneral,
        activo: alum.activo,
        fechaBaja: alum.fechaBaja,
        fechaLimite: mesActualObj?.vencimiento || null,
        periodosMensuales,
        movimientosAbono: historialAbonosUnicos.map(abono => ({
          abonoId: abono.abonoId,
          montoAbono: Number(abono.montoAbono) || 0,
          saldoNoAplicado: Number(abono.saldoNoAplicado) || 0,
          fechaAbono: abono.fechaAbono,
          metodoAbono: abono.metodoAbono,
        })),
        cobroProgramado: false,
        metodoAbono:
          historialAbonosUnicos.length > 0
            ? historialAbonosUnicos[historialAbonosUnicos.length - 1].metodoAbono
            : null,
        fechaPagoReal:
          historialAbonosUnicos.length > 0
            ? historialAbonosUnicos[historialAbonosUnicos.length - 1].fechaAbono
            : null,
      });
    }

    // Deduplicar periodos por clave
    for (const item of resultadoCompleto) {
      if (Array.isArray(item.periodosMensuales)) {
        const vistos = new Set();
        item.periodosMensuales = item.periodosMensuales.filter((p) => {
          if (vistos.has(p.clave)) return false;
          vistos.add(p.clave);
          return true;
        });
      }
    }

    const total = resultadoCompleto.length;
    const paginatedData = resultadoCompleto.slice(skip, skip + limitNum);

    // Los indicadores del encabezado deben abarcar todos los resultados filtrados,
    // no solo la página visible, para que no cambien al paginar.
    const { totalPorRecolectar, totalRecolectado } =
      calcularTotalesCobranza(resultadoCompleto, mesActual, anioActual);

    const responseData = {
      data: paginatedData,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum),
      },
      totales: { totalPorRecolectar, totalRecolectado },
    };

    cache.set(cacheKey, responseData);
    res.json(responseData);
  } catch (error) {
    console.error("❌ Error en /lista-completa:", error);
    res.status(500).json({ error: "Error al obtener pagos" });
  }
});

// ============================================================
// PATCH /actualizar-dia/:id
// ============================================================
router.patch("/actualizar-dia/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const dia = Number(req.body?.nuevoDia);
    if (!Number.isInteger(dia) || dia < 1 || dia > 31) {
      return res.status(400).json({ error: "El día debe ser un entero entre 1 y 31." });
    }

    const pago = await Pago.findOne({ pagoId: id });
    if (!pago) return res.status(404).json({ error: "Pago no encontrado" });
    if (pago.activo === false || pago.estatus !== "Pendiente") {
      return res.status(409).json({
        error: "Solo se puede cambiar el vencimiento de un cargo pendiente y activo. Los movimientos pagados, parciales o cancelados conservan su historial.",
      });
    }

    const tieneAbonos = await Abono.exists({
      pagoId: pago.pagoId,
      activo: { $ne: false },
    });
    if (tieneAbonos) {
      return res.status(409).json({
        error: "El cargo tiene abonos registrados; no se puede modificar su vencimiento.",
      });
    }

    const nuevaFecha = fechaCalendarioConDia(pago.fechaInicioPago, dia);
    if (!nuevaFecha) {
      return res.status(400).json({ error: "La fecha de vencimiento actual del cargo no es válida." });
    }

    pago.diaPago = dia;
    pago.fechaInicioPago = nuevaFecha;
    pago.updatedAt = new Date();
    await pago.save();

    cache.flushAll();
    res.json({ ok: true, mensaje: "Día y fecha de vencimiento actualizados", data: pago });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

export default router;