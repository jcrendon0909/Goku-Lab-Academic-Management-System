import express from "express";
import { requireRole } from "../middleware/auth.js";
import Abono from "../models/Abono.js";
import Pago from "../models/Pago.js";
import Grupo from "../models/Grupo.js";
import Profesor from "../models/Profesor.js";
import Alumno from "../models/Alumno.js";
import Inscripcion from "../models/Inscripcion.js";
import Gasto from "../models/Gasto.js";
import PagoProfesor from "../models/PagoProfesor.js";
import InscripcionVerano from "../models/InscripcionVerano.js";
import PagoExperience from "../models/PagoExperience.js";
import AsignacionProfesorVerano from "../models/AsignacionProfesorVerano.js";
import CursoVerano from "../models/CursoVerano.js";
import { rangoMesCalendario, rangoMesMexico, fechaHoyCalendarioMexico, parseFechaCalendario } from "../utils/fechasCalendario.js";
import { obtenerAsignacionProfesorEnFecha } from "../utils/asignacionesProfesor.js";
import { filtroPagoProfesorPorMesCaptura } from "../utils/filtroPagoProfesorPorMesCaptura.js";

const router = express.Router();

// Datos financieros y operaciones administrativas: acceso exclusivo de administradores.
router.use(requireRole("admin"));

const MESES_LABEL = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
];

// Los rangos de timestamps reales se calculan en America/Mexico_City.
const getRangoFechasMexico = (anio, mes) => rangoMesMexico(anio, mes);

const redondear = (valor) => Math.round((valor || 0) * 100) / 100;

// Los registros nuevos usan fechaPago; createdAt solo respalda registros históricos.
const filtroFechaCobroExperiencias = (inicioCalendario, finCalendario, inicioCaptura, finCaptura) => ({
  $or: [
    // fechaPago es un día civil almacenado a medianoche UTC.
    { fechaPago: { $gte: inicioCalendario, $lt: finCalendario } },
    // Solo los documentos históricos sin fechaPago usan createdAt como respaldo.
    { fechaPago: { $exists: false }, createdAt: { $gte: inicioCaptura, $lt: finCaptura } },
  ],
});

// Devuelve movimientos cobrados en el periodo. Las inscripciones legacy siguen
// usando fechaPago/createdAt hasta que el usuario active explícitamente su historial.
async function obtenerIngresosExperience(inicioCalendario, finCalendario, inicioCaptura, finCaptura) {
  const [pagos, legacy, inscripcionesConMovimientos] = await Promise.all([
    PagoExperience.find({
      fechaPago: { $gte: inicioCalendario, $lt: finCalendario },
      activo: { $ne: false },
    }).lean(),
    InscripcionVerano.find({
      usaHistorialPagos: { $ne: true },
      ...filtroFechaCobroExperiencias(inicioCalendario, finCalendario, inicioCaptura, finCaptura),
    }).lean(),
    // La existencia de cualquier movimiento marca la conversión, incluso si el proceso
    // se interrumpió antes de guardar el indicador en la inscripción.
    PagoExperience.distinct("inscripcionId"),
  ]);

  const movimientos = pagos.map((pago) => ({
    _id: pago._id,
    inscripcionId: pago.inscripcionId,
    idCursoVerano: pago.idCursoVerano,
    idAlumno: pago.idAlumno,
    nombreAlumno: pago.nombreAlumno,
    montoPago: pago.montoPago || 0,
    fechaPago: pago.fechaPago,
    tipoMovimiento: "pago",
  }));
  const idsConMovimientos = new Set(inscripcionesConMovimientos.map((id) => String(id)));
  for (const inscripcion of legacy) {
    if (idsConMovimientos.has(String(inscripcion._id))) continue;
    movimientos.push({
      _id: inscripcion._id,
      inscripcionId: inscripcion._id,
      idCursoVerano: inscripcion.idCursoVerano,
      idAlumno: inscripcion.idAlumno,
      nombreAlumno: inscripcion.nombreAlumno,
      montoPago: inscripcion.montoPago || 0,
      fechaPago: inscripcion.fechaPago || inscripcion.createdAt,
      tipoMovimiento: "legacy",
    });
  }
  return movimientos;
}

// Conserva la proyección de mensualidades regulares del reporte existente.
// El fin del periodo es exclusivo para mantener consistencia con los filtros contables.
const calcularProyeccionMes = (inscripciones, rangoMexico, rangoCalendario) => {
  return inscripciones.reduce((sum, inscripcion) => {
    const inicioPago = parseFechaCalendario(inscripcion.fechaInicioPago);
    if (!inicioPago || inicioPago >= rangoCalendario.fin) return sum;
    if (inscripcion.fechaBaja && new Date(inscripcion.fechaBaja) < rangoMexico.inicio) return sum;
    const fechaFin = inscripcion.fechaFin
      ? parseFechaCalendario(inscripcion.fechaFin)
      : null;
    if (fechaFin && fechaFin < rangoCalendario.inicio) return sum;
    if (inscripcion.estatus === "Baja") return sum;
    return sum + (inscripcion.montoMensualidad || 0);
  }, 0);
};

// ============================================================
// GET /pagos - Reporte de cobranza
// ============================================================
router.get("/pagos", async (req, res) => {
  try {
    const { mes, anio } = req.query;

    const filtro = { activo: { $ne: false } };
    if (mes && anio) {
      const rangoAbonos = rangoMesCalendario(Number(anio), Number(mes));
      filtro.fechaAbono = { $gte: rangoAbonos.inicio, $lt: rangoAbonos.fin };
    }

    const abonos = await Abono.find(filtro).lean();

    const abonosConNombre = abonos.map((abono) => ({
      abonoId: abono.abonoId || "",
      fecha: abono.fechaAbono || abono.createdAt,
      estudiante: abono.nombreAlumno || "Alumno desconocido",
      monto: abono.montoAbono || 0,
      metodoPago: abono.metodoAbono || "Efectivo",
      concepto: "Abono",
      factura: false,
      recibidoPor: abono.recibidoPor || "Sistema",
      saldoAFavor: abono.saldoAFavor || 0,
      observaciones: abono.notas || abono.observaciones || "",
      periodoFacturacion: abono.periodoFacturacion || "",
      estatus: abono.estatus || "",
      notas: abono.notas || "",
      grupoId: abono.grupoId || "",
      pagoId: abono.pagoId || "",
    }));

    const totales = await Abono.aggregate([
      { $match: filtro },
      {
        $group: {
          _id: {
            mes: { $month: "$fechaAbono" },
            anio: { $year: "$fechaAbono" },
          },
          total: { $sum: "$montoAbono" },
          cantidad: { $sum: 1 },
        },
      },
      { $sort: { "_id.anio": -1, "_id.mes": -1 } },
    ]);

    res.json({
      abonos: abonosConNombre,
      totales: totales,
    });
  } catch (error) {
    console.error("❌ Error en GET /reportes/pagos:", error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// GET /rentabilidad-profesores
// ============================================================
router.get("/rentabilidad-profesores", async (req, res) => {
  try {
    const [anioHoy, mesHoy] = fechaHoyCalendarioMexico().split("-");
    const mes = req.query.mes || String(Number(mesHoy));
    const anio = req.query.anio || anioHoy;

    console.log(`📊 Reporte rentabilidad - Mes: ${mes}, Año: ${anio}`);

    const mesNum = parseInt(mes);
    const anioNum = parseInt(anio);

    if (mesNum < 1 || mesNum > 12 || !Number.isFinite(anioNum)) {
      return res.status(400).json({ error: "Mes o año inválido" });
    }
    const { inicio: fechaInicio, fin: fechaFin } = getRangoFechasMexico(anioNum, mesNum);
    const rangoCalendario = rangoMesCalendario(anioNum, mesNum);

    const filtroAbonos = {
      fechaAbono: { $gte: rangoCalendario.inicio, $lt: rangoCalendario.fin },
      activo: { $ne: false },
    };

    const abonos = await Abono.find(filtroAbonos).lean();
    const gruposIds = [...new Set(abonos.map((abono) => String(abono.grupoId || "").trim()).filter(Boolean))];
    const grupos = gruposIds.length
      ? await Grupo.find({ IdGrupo: { $in: gruposIds } }).lean()
      : [];
    const gruposPorId = new Map(grupos.map((grupo) => [String(grupo.IdGrupo), grupo]));

    // La atribución histórica se resuelve con la asignación vigente en la fecha
    // del abono, no con el profesor que actualmente aparece en el grupo.
    const abonosConProfesor = abonos.map((abono) => {
      const grupo = gruposPorId.get(String(abono.grupoId || ""));
      const fechaAbono = parseFechaCalendario(abono.fechaAbono);
      const asignacion = grupo && fechaAbono
        ? obtenerAsignacionProfesorEnFecha(grupo, fechaAbono)
        : null;
      return { ...abono, profesorAsignado: asignacion, nombreCursoGrupo: grupo?.nombreCurso || "Sin grupo" };
    });

    const abonosAtribuidos = abonosConProfesor;


    const ingresosPorProfesor = {};
    for (const abono of abonosAtribuidos) {
      const profesorId = abono.profesorAsignado?.idProfesor || "sin-profesor";
      const profesorNombre = abono.profesorAsignado?.nombreProfesor || "Sin profesor";
      const grupoId = abono.grupoId;
      const grupoNombre = abono.nombreCursoGrupo;
      const monto = abono.montoAbono || 0;
      const idAlumno = abono.idAlumno;

      if (!ingresosPorProfesor[profesorId]) {
        ingresosPorProfesor[profesorId] = {
          idProfesor: profesorId,
          nombre: profesorNombre,
          ingresos: 0,
          grupos: {},
        };
      }

      if (!ingresosPorProfesor[profesorId].grupos[grupoId]) {
        ingresosPorProfesor[profesorId].grupos[grupoId] = {
          idGrupo: grupoId,
          nombreCurso: grupoNombre,
          ingresosGrupo: 0,
          alumnos: new Set(),
          tipo: "regular",
        };
      }

      ingresosPorProfesor[profesorId].ingresos += monto;
      ingresosPorProfesor[profesorId].grupos[grupoId].ingresosGrupo += monto;
      if (idAlumno) {
        ingresosPorProfesor[profesorId].grupos[grupoId].alumnos.add(idAlumno);
      }
    }

    // El gasto de nómina se reconoce en el mes en que se captura el pago.
    // fecha puede reflejar el periodo trabajado y no la fecha de desembolso.
    const filtroPagosProf = filtroPagoProfesorPorMesCaptura(rangoCalendario.inicio, rangoCalendario.fin);

    const pagosProfesores = await PagoProfesor.aggregate([
      { $match: filtroPagosProf },
      {
        $lookup: {
          from: "profesores",
          localField: "idProfesor",
          foreignField: "idProfesor",
          as: "profesorInfo",
        },
      },
      { $unwind: { path: "$profesorInfo", preserveNullAndEmptyArrays: true } },
    ]);

    console.log(`💰 Pagos activos a profesores en el mes: ${pagosProfesores.length}`);

    const costosPorProfesor = {};
    for (const pago of pagosProfesores) {
      const profesorId = pago.profesorInfo?.idProfesor || pago.idProfesor || "sin-profesor";
      const profesorNombre = pago.profesorInfo?.nombre || pago.nombreProfesor || "Sin profesor";

      if (!costosPorProfesor[profesorId]) {
        costosPorProfesor[profesorId] = {
          idProfesor: profesorId,
          nombre: profesorNombre,
          costoTotal: 0,
          pagos: [],
        };
      }
      costosPorProfesor[profesorId].costoTotal += pago.montoCalculado || 0;
      costosPorProfesor[profesorId].pagos.push(pago);
    }

    // 3. INGRESOS DE PROGRAMAS ESPECIALES.
    // La fechaPago determina el mes contable de los ingresos nuevos.
    // Las asignaciones solo distribuyen ingresos; nunca generan costos.
    const inscripcionesVeranoMes = await obtenerIngresosExperience(rangoCalendario.inicio, rangoCalendario.fin, fechaInicio, fechaFin);

    const idsCursosVeranoMes = [...new Set(
      inscripcionesVeranoMes.map((inscripcion) => inscripcion.idCursoVerano).filter(Boolean)
    )];
    const [cursosVeranoMes, profesoresCatalogo] = await Promise.all([
      idsCursosVeranoMes.length
        ? CursoVerano.find({ idCursoVerano: { $in: idsCursosVeranoMes } }).lean()
        : Promise.resolve([]),
      Profesor.find().lean(),
    ]);
    const cursosVeranoPorId = new Map(
      cursosVeranoMes.map((curso) => [curso.idCursoVerano, curso])
    );
    const inscripcionesPorCurso = new Map();
    for (const inscripcion of inscripcionesVeranoMes) {
      const lista = inscripcionesPorCurso.get(inscripcion.idCursoVerano) || [];
      lista.push(inscripcion);
      inscripcionesPorCurso.set(inscripcion.idCursoVerano, lista);
    }
    const nombresProfesores = new Map(
      profesoresCatalogo.map((profesor) => [profesor.idProfesor, profesor.nombre])
    );

    for (const [idCursoVerano, inscripcionesCurso] of inscripcionesPorCurso.entries()) {
      const curso = cursosVeranoPorId.get(idCursoVerano);
      const asignacionesVerano = await AsignacionProfesorVerano.find({ idCursoVerano }).lean();
      const ingresoCurso = inscripcionesCurso.reduce(
        (sum, inscripcion) => sum + (inscripcion.montoPago || 0), 0
      );
      const horasTotales = asignacionesVerano.reduce((sum, asignacion) => {
        const dias = Array.isArray(asignacion.dias) ? asignacion.dias.length : 0;
        return sum + dias * (asignacion.horasPorDia || 0) * (asignacion.semanas || 1);
      }, 0);
      if (ingresoCurso <= 0 || horasTotales <= 0) continue;

      for (const asignacion of asignacionesVerano) {
        const dias = Array.isArray(asignacion.dias) ? asignacion.dias.length : 0;
        const horasProfesor = dias * (asignacion.horasPorDia || 0) * (asignacion.semanas || 1);
        if (horasProfesor <= 0) continue;
        const profesorId = asignacion.idProfesor || "sin-profesor";
        if (!ingresosPorProfesor[profesorId]) {
          ingresosPorProfesor[profesorId] = {
            idProfesor: profesorId,
            nombre: nombresProfesores.get(profesorId) || "Sin profesor",
            ingresos: 0,
            grupos: {},
          };
        }
        const profesor = ingresosPorProfesor[profesorId];
        const ingresoAsignado = (horasProfesor / horasTotales) * ingresoCurso;
        profesor.ingresos += ingresoAsignado;
        if (!profesor.grupos[idCursoVerano]) {
          profesor.grupos[idCursoVerano] = {
            idGrupo: idCursoVerano,
            nombreCurso: curso?.nombre || "Programa especial",
            ingresosGrupo: 0,
            alumnos: new Set(),
            tipo: "extra",
          };
        }
        const grupo = profesor.grupos[idCursoVerano];
        grupo.ingresosGrupo += ingresoAsignado;
        for (const inscripcion of inscripcionesCurso) {
          if (inscripcion.idAlumno) grupo.alumnos.add(inscripcion.idAlumno);
        }
      }
    }

    const todosLosProfesores = new Set([
      ...Object.keys(ingresosPorProfesor),
      ...Object.keys(costosPorProfesor),
    ]);

    console.log(`👨‍🏫 Profesores encontrados: ${todosLosProfesores.size}`);

    const profesoresData = Array.from(todosLosProfesores).map((profesorId) => {
      const profIngresos = ingresosPorProfesor[profesorId] || {
        idProfesor: profesorId,
        nombre: "Sin profesor",
        ingresos: 0,
        grupos: {},
      };
      const profCostos = costosPorProfesor[profesorId] || {
        idProfesor: profesorId,
        nombre: "Sin profesor",
        costoTotal: 0,
        pagos: [],
      };

      const nombre = profIngresos.nombre !== "Sin profesor" ? profIngresos.nombre : profCostos.nombre;

      const ingresos = profIngresos.ingresos;
      const costo = profCostos.costoTotal;
      const utilidad = ingresos - costo;
      const porcentaje = ingresos > 0 ? (utilidad / ingresos) * 100 : 0;

      const gruposData = Object.values(profIngresos.grupos).map((g) => ({
        idGrupo: g.idGrupo,
        nombreCurso: g.nombreCurso,
        ingresosGrupo: g.ingresosGrupo,
        cantidadAlumnos: g.alumnos.size,
        tipo: g.tipo || "regular",
      }));
      const ingresosRegulares = gruposData
        .filter((grupo) => grupo.tipo === "regular")
        .reduce((sum, grupo) => sum + grupo.ingresosGrupo, 0);
      const ingresosExtras = gruposData
        .filter((grupo) => grupo.tipo === "extra")
        .reduce((sum, grupo) => sum + grupo.ingresosGrupo, 0);

      return {
        idProfesor: profesorId,
        nombre: nombre,
        ingresos: Math.round(ingresos * 100) / 100,
        ingresosRegulares: Math.round(ingresosRegulares * 100) / 100,
        ingresosExtras: Math.round(ingresosExtras * 100) / 100,
        costo: Math.round(costo * 100) / 100,
        utilidad: Math.round(utilidad * 100) / 100,
        porcentaje: Math.round(porcentaje * 100) / 100,
        cantidadGrupos: gruposData.length,
        cantidadAlumnos: gruposData.reduce((sum, g) => sum + g.cantidadAlumnos, 0),
        grupos: gruposData,
      };
    });

    const profesoresFiltrados = profesoresData.filter(
      (prof) => prof.ingresos > 0 || prof.costo > 0 || prof.cantidadGrupos > 0
    );

    profesoresFiltrados.sort((a, b) => b.ingresos - a.ingresos);

    console.log(`📊 Profesores en respuesta: ${profesoresFiltrados.length}`);

    res.json(profesoresFiltrados);
  } catch (error) {
    console.error("❌ Error en GET /reportes/rentabilidad-profesores:", error);
    res.status(500).json({ error: error.message });
  }
});


// ============================================================
// GET /rentabilidad-global
// ============================================================
router.get("/rentabilidad-global", async (req, res) => {
  try {
    const [anioHoy, mesHoy] = fechaHoyCalendarioMexico().split("-");
    const mes = Number.parseInt(req.query.mes, 10) || Number(mesHoy);
    const anio = Number.parseInt(req.query.anio, 10) || Number(anioHoy);

    if (mes < 1 || mes > 12) {
      return res.status(400).json({ error: "Mes inválido" });
    }

    const { inicio, fin } = getRangoFechasMexico(anio, mes);
    const rangoGastos = rangoMesCalendario(anio, mes);
    const rangoPagos = rangoMesCalendario(anio, mes);
    const mesLabel = MESES_LABEL[mes - 1];

    const [abonos, inscripcionesVerano, gastos, pagosProfesores, profesores, todasInscripciones] = await Promise.all([
      Abono.find({ fechaAbono: { $gte: rangoPagos.inicio, $lt: rangoPagos.fin }, activo: { $ne: false } }).lean(),
      // La fecha de cobro explícita manda; createdAt solo respalda registros históricos.
      obtenerIngresosExperience(rangoPagos.inicio, rangoPagos.fin, inicio, fin),
      Gasto.find({
        // La fecha es la fuente de verdad; mes/anio son campos derivados y legacy.
        fecha: { $gte: rangoGastos.inicio, $lt: rangoGastos.fin },
        activo: { $ne: false },
        categoria: { $ne: "Profesores" },
      }).lean(),
      // Nómina por fecha de captura del movimiento, no por la fecha de trabajo seleccionada.
      PagoProfesor.find(filtroPagoProfesorPorMesCaptura(rangoPagos.inicio, rangoPagos.fin)).lean(),
      Profesor.find().lean(),
      Inscripcion.find().lean(),
    ]);

    const ingresosRegulares = abonos.reduce((sum, abono) => sum + (abono.montoAbono || 0), 0);
    const ingresosVerano = inscripcionesVerano.reduce((sum, inscripcion) => sum + (inscripcion.montoPago || 0), 0);
    const totalIngresos = ingresosRegulares + ingresosVerano;
    const ingresosProyectadosRegulares = calcularProyeccionMes(todasInscripciones, { inicio, fin }, rangoPagos);
    const totalIngresosProyectados = ingresosProyectadosRegulares + ingresosVerano;

    const gastosPorCategoria = new Map();
    for (const gasto of gastos) {
      const categoria = gasto.categoria || "Otros";
      gastosPorCategoria.set(categoria, (gastosPorCategoria.get(categoria) || 0) + (gasto.monto || 0));
    }
    const totalGastos = gastos.reduce((sum, gasto) => sum + (gasto.monto || 0), 0);

    const nombresProfesores = new Map(
      profesores.map((profesor) => [profesor.idProfesor, profesor.nombre])
    );
    const nominaPorProfesor = new Map();
    for (const pago of pagosProfesores) {
      const idProfesor = pago.idProfesor || "sin-profesor";
      const nombre = nombresProfesores.get(idProfesor) || pago.nombreProfesor || "Sin nombre";
      const actual = nominaPorProfesor.get(idProfesor) || { idProfesor, nombre, costo: 0 };
      actual.costo += pago.montoCalculado || 0;
      nominaPorProfesor.set(idProfesor, actual);
    }

    const totalNomina = Array.from(nominaPorProfesor.values())
      .reduce((sum, profesor) => sum + profesor.costo, 0);
    const totalEgresos = totalGastos + totalNomina;
    const utilidad = totalIngresos - totalEgresos;
    const utilidadProyectada = totalIngresosProyectados - totalEgresos;
    const porcentajeUtilidad = totalIngresos > 0 ? (utilidad / totalIngresos) * 100 : 0;

    const fuentesIngreso = [
      { id: "regular", label: "Mensualidades Cobradas", monto: ingresosRegulares },
      { id: "extras", label: "GōkuLab Experiences", monto: ingresosVerano },
    ].filter((fuente) => fuente.monto > 0);

    const fuentesEgreso = [
      { id: "gastos-totales", label: "Gastos Operativos", monto: totalGastos },
      { id: "nomina-total", label: "Nómina (Profesores)", monto: totalNomina },
    ].filter((fuente) => fuente.monto > 0);

    res.json({
      periodo: { anio, mes, mesLabel, label: `${mesLabel} ${anio}` },
      ingresos: {
        fuentes: fuentesIngreso,
        total: redondear(totalIngresos),
        proyectado: redondear(totalIngresosProyectados),
      },
      egresos: { fuentes: fuentesEgreso, total: redondear(totalEgresos) },
      utilidad: redondear(utilidad),
      utilidadProyectada: redondear(utilidadProyectada),
      porcentajeUtilidad: redondear(porcentajeUtilidad),
      desgloseGastos: Array.from(gastosPorCategoria.entries())
        .map(([categoria, monto]) => ({ categoria, monto: redondear(monto) })),
      desgloseProfesores: Array.from(nominaPorProfesor.values())
        .map((profesor) => ({ ...profesor, costo: redondear(profesor.costo) }))
        .sort((a, b) => b.costo - a.costo),
      variacionVsMesAnterior: { monto: 0, porcentaje: null },
    });
  } catch (error) {
    console.error("❌ Error en GET /reportes/rentabilidad-global:", error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// GET /utilidad-mensual
// ============================================================
router.get("/utilidad-mensual", async (req, res) => {
  try {
    const anio = Number.parseInt(req.query.anio, 10) || Number(fechaHoyCalendarioMexico().slice(0, 4));
    const meses = [];
    const todasInscripciones = await Inscripcion.find().lean();

    for (let mes = 1; mes <= 12; mes++) {
      const { inicio, fin } = getRangoFechasMexico(anio, mes);
      const rangoGastos = rangoMesCalendario(anio, mes);
      const rangoPagos = rangoMesCalendario(anio, mes);
      const mesLabel = MESES_LABEL[mes - 1];

      const [abonos, inscripcionesVerano, gastos, pagosProfesores] = await Promise.all([
        Abono.find({ fechaAbono: { $gte: rangoPagos.inicio, $lt: rangoPagos.fin }, activo: { $ne: false } }).lean(),
        // La fecha de cobro explícita manda; createdAt solo respalda registros históricos.
        obtenerIngresosExperience(rangoPagos.inicio, rangoPagos.fin, inicio, fin),
        Gasto.find({
          // La fecha es la fuente de verdad; mes/anio son campos derivados y legacy.
        fecha: { $gte: rangoGastos.inicio, $lt: rangoGastos.fin },
        activo: { $ne: false },
        categoria: { $ne: "Profesores" },
        }).lean(),
        // La nómina se reconoce en el mes de captura del movimiento.
        PagoProfesor.find({
          createdAt: { $gte: rangoPagos.inicio, $lt: rangoPagos.fin },
          activo: { $ne: false },
        }).lean(),
      ]);

      const ingresosVerano = inscripcionesVerano.reduce(
        (sum, inscripcion) => sum + (inscripcion.montoPago || 0), 0
      );
      const ingresos = abonos.reduce((sum, abono) => sum + (abono.montoAbono || 0), 0)
        + ingresosVerano;
      const ingresosProyectados = calcularProyeccionMes(todasInscripciones, { inicio, fin }, rangoPagos)
        + ingresosVerano;
      const gastosMonto = gastos.reduce((sum, gasto) => sum + (gasto.monto || 0), 0);
      const costoProfesores = pagosProfesores.reduce((sum, pago) => sum + (pago.montoCalculado || 0), 0);
      const egresos = gastosMonto + costoProfesores;
      const utilidad = ingresos - egresos;
      const porcentajeUtilidad = ingresos > 0 ? (utilidad / ingresos) * 100 : 0;

      meses.push({
        mesNum: mes,
        mesLabel,
        label: `${mesLabel} ${anio}`,
        ingresos: redondear(ingresos),
        ingresosProyectados: redondear(ingresosProyectados),
        gastos: redondear(gastosMonto),
        costoProfesores: redondear(costoProfesores),
        egresos: redondear(egresos),
        utilidad: redondear(utilidad),
        utilidadProyectada: redondear(ingresosProyectados - egresos),
        porcentajeUtilidad: redondear(porcentajeUtilidad),
      });
    }

    res.json({ anio, meses });
  } catch (error) {
    console.error("❌ Error en GET /reportes/utilidad-mensual:", error);
    res.status(500).json({ error: error.message });
  }
});

export default router;