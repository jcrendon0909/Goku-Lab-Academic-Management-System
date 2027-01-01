import express from 'express';
import { requireRole } from '../middleware/auth.js';
import mongoose from 'mongoose';
import Asistencia from '../models/Asistencia.js';
import SesionClase from '../models/SesionClase.js';
import Grupo from '../models/Grupo.js';
import Inscripcion from '../models/Inscripcion.js';
import Reagendacion from '../models/Reagendacion.js';
import ClaseCancelada from '../models/ClaseCancelada.js';
import { obtenerAsignacionProfesorEnFecha } from "../utils/asignacionesProfesor.js";
import { parseFechaCalendario, fechaHoyCalendarioMexico, horaMexico, fechaCalendarioMexico, rangoDiaMexico } from '../utils/fechasCalendario.js';

const router = express.Router();

// ============================================================
// HELPERS
// ============================================================

/**
 * Convierte "YYYY-MM-DD" a un Date normalizado a 00:00:00 UTC.
 */
function parseFechaUTC(fechaStr) {
  return new Date(fechaStr + 'T00:00:00.000Z');
}

/**
 * Devuelve { inicio, fin } del día en UTC a partir de "YYYY-MM-DD".
 */
function rangoDiaUTC(fechaStr) {
  const inicio = new Date(fechaStr + 'T00:00:00.000Z');
  const fin = new Date(fechaStr + 'T23:59:59.999Z');
  return { inicio, fin };
}

/**
 * Devuelve el nombre del día de la semana en español, capitalizado.
 * Ej: "2026-09-28" → "Lunes"
 */
function getDiaSemanaCapitalizado(fechaStr) {
  const [anio, mes, dia] = fechaStr.split('-').map(Number);
  const fechaUTC = new Date(Date.UTC(anio, mes - 1, dia));
  const dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const nombre = dias[fechaUTC.getUTCDay()];
  return nombre.charAt(0).toUpperCase() + nombre.slice(1);
}

/**
 * Calcula horaFin a partir de horaInicio ("16:00") y duración ("1:30 hr").
 * Si no puede parsear, devuelve ''.
 */
function calcularHoraFin(horaInicio, duracion) {
  if (!horaInicio || !duracion) return '';
  try {
    const [h, m] = horaInicio.split(':').map(Number);
    let minutosDur = 0;
    const matchHM = duracion.match(/^(\d+):(\d+)/);
    const matchH = duracion.match(/^(\d+)\s*(hora|hr)/i);
    const matchM = duracion.match(/^(\d+)\s*min/i);
    if (matchHM) minutosDur = parseInt(matchHM[1]) * 60 + parseInt(matchHM[2]);
    else if (matchH) minutosDur = parseInt(matchH[1]) * 60;
    else if (matchM) minutosDur = parseInt(matchM[1]);
    else return '';

    const totalMin = h * 60 + m + minutosDur;
    const hFin = Math.floor(totalMin / 60) % 24;
    const mFin = totalMin % 60;
    return `${String(hFin).padStart(2, '0')}:${String(mFin).padStart(2, '0')}`;
  } catch {
    return '';
  }
}

/**
 * Devuelve los alumnos vigentes en un grupo a una fecha dada.
 * Regla: inscripción con estatus 'Activa' O ('Finalizada' pero fechaFin >= fecha).
 * También excluye 'Baja' e 'Inactiva'.
 */
async function puedeAccederGrupo(req, idGrupo, fechaReferencia = fechaHoyCalendarioMexico()) {
  if (String(req.user?.rol || "").toLowerCase() === "admin") return true;
  const idProfesor = String(req.user?.idProfesor || "");
  if (!idProfesor) return false;
  const grupo = await Grupo.findOne({ IdGrupo: idGrupo }).lean();
  if (!grupo) return false;
  const asignacion = obtenerAsignacionProfesorEnFecha(grupo, parseFechaCalendario(fechaReferencia));
  return Boolean(asignacion && asignacion.idProfesor === idProfesor);
}

async function puedeAccederSesion(req, sesion) {
  if (String(req.user?.rol || "").toLowerCase() === "admin") return true;
  const idProfesor = String(req.user?.idProfesor || "");
  if (!idProfesor) return false;
  const profesoresSesion = [
    sesion.idProfesorTitular,
    sesion.idProfesorReal,
  ].filter(Boolean).map(String);
  // Si la sesión conserva snapshot de profesor, ese registro histórico manda.
  // No conceder acceso por la asignación actual del grupo cuando contradice el snapshot.
  if (profesoresSesion.length > 0) return profesoresSesion.includes(idProfesor);
  return puedeAccederGrupo(req, sesion.idGrupo, sesion.fecha);
}

async function filtrarAsistenciasAccesibles(req, asistencias) {
  if (String(req.user?.rol || "").toLowerCase() === "admin") return asistencias;

  const permitidas = [];
  for (const asistencia of asistencias) {
    const sesion =
      asistencia.idSesion && typeof asistencia.idSesion === "object"
        ? asistencia.idSesion
        : null;
    const fecha = asistencia.fecha instanceof Date
      ? asistencia.fecha.toISOString().slice(0, 10)
      : String(asistencia.fecha || "").slice(0, 10);
    const acceso = sesion
      ? await puedeAccederSesion(req, sesion)
      : await puedeAccederGrupo(req, asistencia.idGrupo, fecha);
    if (acceso) permitidas.push(asistencia);
  }
  return permitidas;
}

async function puedeAccederReagendacion(req, reagendacion) {
  if (String(req.user?.rol || "").toLowerCase() === "admin") return true;
  const idProfesor = String(req.user?.idProfesor || "");
  if (!idProfesor) return false;

  if (String(reagendacion.idProfesorOriginal || "") === idProfesor ||
      String(reagendacion.idProfesorNuevo || "") === idProfesor) {
    return true;
  }

  const accesoOrigen = reagendacion.idGrupoOrigen && reagendacion.fechaHoraOriginal
    ? await puedeAccederGrupo(
        req,
        reagendacion.idGrupoOrigen,
        fechaCalendarioMexico(reagendacion.fechaHoraOriginal)
      )
    : false;
  if (accesoOrigen) return true;

  return Boolean(
    reagendacion.idGrupoNuevo &&
    reagendacion.fechaHoraNueva &&
    await puedeAccederGrupo(
      req,
      reagendacion.idGrupoNuevo,
      fechaCalendarioMexico(reagendacion.fechaHoraNueva)
    )
  );
}

async function alumnosVigentesEnGrupo(idGrupo, fecha) {
  const inscripciones = await Inscripcion.find({
    grupoId: idGrupo,
    $or: [
      { estatus: 'Activa' },
      { estatus: 'Finalizada', fechaFin: { $gte: fecha } },
    ],
  })
    .lean()
    .select('idAlumno nombreAlumno modalidad estatus fechaInicioPago fechaFin -_id');

  return inscripciones;
}

const ESTADOS_ASISTENCIA_VALIDOS = new Set([
  'presente', 'ausente', 'justificado', 'retardo', 'reagendado', 'pendiente', 'cancelado',
]);

/**
 * Valida que cada registro corresponda a un alumno inscrito o a una
 * reagendación real hacia el grupo/fecha/sesión. Nunca confiar en IDs enviados
 * por el navegador sin comprobar su relación con la sesión.
 */
async function validarAlumnosParaAsistencia(registros, { idGrupo, fecha, idSesion = null }) {
  if (!Array.isArray(registros)) return 'La lista de alumnos no es válida.';
  const vistos = new Set();
  const regulares = [];
  const reagendados = [];

  for (const registro of registros) {
    const idAlumno = String(registro?.idAlumno || '').trim();
    const tipoRegistro = registro?.tipoRegistro || 'regular';
    const estado = registro?.estado || 'ausente';
    if (!idAlumno) return 'Todos los registros deben incluir un alumno válido.';
    if (!['regular', 'reagendacion'].includes(tipoRegistro)) return 'Tipo de registro de asistencia inválido.';
    if (!ESTADOS_ASISTENCIA_VALIDOS.has(estado)) return 'Estado de asistencia inválido.';
    const llave = tipoRegistro + ':' + idAlumno;
    if (vistos.has(llave)) return 'La lista contiene alumnos duplicados.';
    vistos.add(llave);

    if (tipoRegistro === 'regular') {
      regulares.push(idAlumno);
    } else {
      const idReagendacion = String(registro.idReagendacion || '').trim();
      if (!idReagendacion) return 'La asistencia reagendada debe incluir su identificador de reagendación.';
      reagendados.push({ idAlumno, idReagendacion });
    }
  }

  const fechaDia = fecha instanceof Date ? fecha : parseFechaUTC(String(fecha).slice(0, 10));
  if (Number.isNaN(fechaDia.getTime())) return 'La fecha de asistencia no es válida.';
  if (regulares.length) {
    const inscripciones = await Inscripcion.find({
      idAlumno: { $in: regulares },
      grupoId: idGrupo,
      $or: [
        { estatus: 'Activa' },
        { estatus: 'Finalizada', fechaFin: { $gte: fechaDia } },
      ],
    }).select('idAlumno').lean();
    const permitidos = new Set(inscripciones.map((inscripcion) => String(inscripcion.idAlumno)));
    if (regulares.some((idAlumno) => !permitidos.has(idAlumno))) {
      return 'La lista incluye alumnos que no tienen una inscripción vigente en este grupo para la fecha indicada.';
    }
  }

  const fechaStr = fechaDia.toISOString().slice(0, 10);
  const rangoDestino = rangoDiaMexico(new Date(`${fechaStr}T12:00:00.000Z`));
  for (const registro of reagendados) {
    const reagendacion = await Reagendacion.findOne({
      ReagendacionId: registro.idReagendacion,
      idAlumno: registro.idAlumno,
      idGrupoNuevo: idGrupo,
      fechaHoraNueva: { $gte: rangoDestino.inicio, $lt: rangoDestino.fin },
      estatus: 'reagendado',
      ...(idSesion ? { idSesionDestino: idSesion } : {}),
    }).select('ReagendacionId').lean();
    if (!reagendacion) {
      return 'La lista incluye una reagendación que no corresponde a este alumno, grupo, fecha o sesión.';
    }
  }

  return null;
}

/**
 * Crea (o devuelve) la SesionClase para un grupo en una fecha.
 * Idempotente: si ya existe, la devuelve tal cual.
 */
async function obtenerOCrearSesion(grupo, fechaStr) {
  const fecha = parseFechaUTC(fechaStr);
  const asignacionProfesor = obtenerAsignacionProfesorEnFecha(grupo, fecha);
  const idProfesorTitular = asignacionProfesor?.idProfesor || "";
  const nombreProfesorTitular = asignacionProfesor?.nombreProfesor || "";
  const horaInicio = grupo.horaClase || '';
  const horaFin = calcularHoraFin(horaInicio, grupo.duracionClase);

  // Buscar existente
  let sesion = await SesionClase.findOne({
    idGrupo: grupo.IdGrupo,
    fecha,
    horaInicio,
  });

  if (sesion) return sesion;

  // Crear nueva
  sesion = await SesionClase.create({
    idGrupo: grupo.IdGrupo,
    fecha,
    horaInicio,
    horaFin,
    duracionClase: grupo.duracionClase || '1:30 hr',
    idProfesorTitular,
    nombreProfesorTitular,
    idProfesorReal: idProfesorTitular,
    nombreProfesorReal: nombreProfesorTitular,
    estado: 'programada',
  });

  return sesion;
}

/**
 * Sincroniza ClaseCancelada con el estado de una SesionClase.
 * - Si estado === 'cancelada'  → upsert ClaseCancelada con estatus 'activa'
 * - Si estado !== 'cancelada'  → marcar ClaseCancelada existente como 'revertida'
 *
 * El claseCanceladaId se deriva del idSesion para que sea idempotente.
 */
async function sincronizarClaseCancelada(sesion, motivo = '', canceladoPor = '') {
  const fechaStr = sesion.fecha.toISOString().split('T')[0];
  const filtro = {
    idGrupo: sesion.idGrupo,
    fecha: new Date(fechaStr + 'T00:00:00.000Z'),
  };

  if (sesion.estado === 'cancelada') {
    // Upsert: si ya existe una cancelación activa para ese grupo/fecha, actualizarla
    const existente = await ClaseCancelada.findOne({ ...filtro, estatus: 'activa' });
    if (existente) {
      existente.motivo = motivo || existente.motivo || 'Clase cancelada';
      existente.canceladoPor = canceladoPor || existente.canceladoPor;
      existente.nota = `Sesión ${sesion._id} marcada como cancelada`;
      await existente.save();
      return existente;
    }

    const claseCanceladaId = `CC-${sesion._id}`;
    const nueva = await ClaseCancelada.create({
      claseCanceladaId,
      idGrupo: sesion.idGrupo,
      fecha: new Date(fechaStr + 'T00:00:00.000Z'),
      motivo: motivo || 'Clase cancelada',
      canceladoPor: canceladoPor || '',
      nota: `Sesión ${sesion._id} marcada como cancelada`,
      estatus: 'activa',
    });
    return nueva;
  }

  // Si el estado ya no es 'cancelada', revertir la cancelación si existía
  await ClaseCancelada.updateMany(
    { ...filtro, estatus: 'activa' },
    { $set: { estatus: 'revertida', nota: `Revertida: sesión pasó a estado '${sesion.estado}'` } }
  );
}

// ============================================================
// GET /profesor/:idProfesor
// Devuelve los grupos del profesor con la lista de alumnos para una fecha.
// AHORA también incluye estado de la sesión y reagendaciones correctamente.
// ============================================================
router.get('/profesor/:idProfesor', async (req, res) => {
  try {
    const { idProfesor } = req.params;
    let { fecha } = req.query;

    if (!idProfesor) {
      return res.status(400).json({ error: 'ID de profesor requerido' });
    }
    if (String(req.user?.rol || "").toLowerCase() !== "admin" &&
        String(req.user?.idProfesor || "") !== String(idProfesor)) {
      return res.status(403).json({ error: "Solo puedes consultar tu propia asistencia." });
    }
    if (!fecha) {
      fecha = fechaHoyCalendarioMexico();
    }

    const { inicio, fin } = rangoDiaUTC(fecha);
    const diaSemana = getDiaSemanaCapitalizado(fecha);

    // 1. Grupos activos del profesor que dan clase ese día
    const gruposCandidatos = await Grupo.find({
      Estatus: 'Activo',
      diaClase: diaSemana,
    }).lean();
    const fechaConsulta = parseFechaCalendario(fecha);
    const grupos = gruposCandidatos.filter((grupo) =>
      obtenerAsignacionProfesorEnFecha(grupo, fechaConsulta)?.idProfesor === String(idProfesor)
    );

    // 2. Para cada grupo: alumnos vigentes + asistencias + estado de sesión
    const gruposConAlumnos = await Promise.all(
      grupos.map(async (grupo) => {
        const sesion = await obtenerOCrearSesion(grupo, fecha);

        const inscripciones = await alumnosVigentesEnGrupo(grupo.IdGrupo, parseFechaUTC(fecha));
        const idsAlumnos = inscripciones.map((i) => i.idAlumno);

        const asistencias = await Asistencia.find({
          idAlumno: { $in: idsAlumnos },
          idGrupo: grupo.IdGrupo,
          fecha: { $gte: inicio, $lte: fin },
          tipoRegistro: 'regular',
        }).lean();

        const asistMap = {};
        asistencias.forEach((a) => {
          asistMap[a.idAlumno] = a;
        });

        return {
          idGrupo: grupo.IdGrupo,
          nombreCurso: grupo.nombreCurso,
          diaClase: grupo.diaClase,
          horaClase: grupo.horaClase,
          duracionClase: grupo.duracionClase,
          idSesion: sesion._id,
          estadoSesion: sesion.estado,
          esSustitucion: sesion.esSustitucion,
          idProfesorReal: sesion.idProfesorReal,
          nombreProfesorReal: sesion.nombreProfesorReal,
          alumnos: inscripciones.map((ins) => ({
            idAlumno: ins.idAlumno,
            nombreAlumno: ins.nombreAlumno,
            modalidad: ins.modalidad || 'Presencial',
            estadoAsistencia: asistMap[ins.idAlumno]?.estado || 'ausente',
            comentario: asistMap[ins.idAlumno]?.comentario || '',
          })),
          esReagendacion: false,
        };
      })
    );

    // 3. Reagendaciones que este profesor debe atender ese día
    // FIX BUG: antes buscaba por idProfesor (campo inexistente), ahora idProfesorNuevo
    const rangoReagendaciones = rangoDiaMexico(new Date(`${fecha}T12:00:00.000Z`));
    const reagendaciones = await Reagendacion.find({
      idProfesorNuevo: idProfesor,
      fechaHoraNueva: { $gte: rangoReagendaciones.inicio, $lt: rangoReagendaciones.fin },
      estatus: 'reagendado',
    }).lean();

    // 3b. Excluir las que ya fueron atendidas (asistioAlDestino = true)
    const reagendacionesPendientes = reagendaciones.filter((r) => !r.asistioAlDestino);

    const reagendacionesConAlumno = await Promise.all(
      reagendacionesPendientes.map(async (reag) => {
        const inscripcion = await Inscripcion.findOne({
          idAlumno: reag.idAlumno,
          grupoId: reag.idGrupoNuevo,
        })
          .lean()
          .select('nombreAlumno -_id');

        return {
          idGrupo: reag.idGrupoNuevo || `REAG-${reag._id}`,
          nombreCurso: reag.nombreCurso || 'Clase reagendada',
          diaClase: 'Reagendación',
          horaClase: reag.fechaHoraNueva
            ? horaMexico(reag.fechaHoraNueva)
            : '',
          duracionClase: reag.duracion || '2 horas',
          idSesion: reag.idSesionDestino || null,
          estadoSesion: 'programada',
          alumnos: [
            {
              idAlumno: reag.idAlumno,
              nombreAlumno:
                reag.nombreAlumno || inscripcion?.nombreAlumno || 'Alumno',
              modalidad: reag.modalidad || 'Presencial',
              estadoAsistencia: 'pendiente',
            },
          ],
          esReagendacion: true,
          reagendacionId: reag._id,
        };
      })
    );

    // 4. Devolver todo junto (compatible con el frontend actual)
    const resultado = [...gruposConAlumnos, ...reagendacionesConAlumno];
    res.json(resultado);
  } catch (error) {
    console.error('❌ Error GET /asistencia/profesor/:idProfesor:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// POST /guardar
// Guarda asistencias en lote (compatibilidad con frontend actual).
// Internamente también actualiza la SesionClase correspondiente.
// ============================================================
router.post('/guardar', requireRole("admin", "profesor"), async (req, res) => {
  try {
    const { asistencias, estadoSesion, observaciones } = req.body;

    if (!asistencias || !Array.isArray(asistencias) || asistencias.length === 0) {
      return res.status(400).json({ error: 'No se enviaron asistencias' });
    }

    for (const asistencia of asistencias) {
      if (!asistencia || !asistencia.idGrupo || !asistencia.fecha) {
        return res.status(400).json({ error: "Cada asistencia debe incluir grupo y fecha." });
      }
      const fechaTexto = String(asistencia.fecha);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaTexto)) {
        return res.status(400).json({ error: "Una de las fechas de asistencia no es válida." });
      }
      const fecha = parseFechaUTC(fechaTexto);
      if (Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== fechaTexto) {
        return res.status(400).json({ error: "Una de las fechas de asistencia no es válida." });
      }
    }

    // Un profesor solo puede registrar asistencia en grupos donde está asignado
    // como titular o como profesor real de la sesión.
    if (String(req.user?.rol || "").toLowerCase() !== "admin") {
      for (const asistencia of asistencias) {
        const fecha = parseFechaUTC(asistencia.fecha);
        const sesion = await SesionClase.findOne({
          idGrupo: asistencia.idGrupo,
          fecha,
        }).lean();
        // Si ya existe una sesión, su asignación histórica/snapshot es la autoridad.
        // La asignación actual del grupo no debe permitir sobrescribir la asistencia de otro profesor.
        const accesoPermitido = sesion
          ? await puedeAccederSesion(req, sesion)
          : await puedeAccederGrupo(req, asistencia.idGrupo, asistencia.fecha);
        if (!accesoPermitido) {
          return res.status(403).json({
            error: "No tienes permisos para registrar asistencia en el grupo " + asistencia.idGrupo,
          });
        }
      }
    }

    const gruposParaValidar = new Map();
    for (const asistencia of asistencias) {
      if (!asistencia?.idGrupo || !asistencia?.fecha) {
        return res.status(400).json({ error: "Cada asistencia debe incluir grupo y fecha." });
      }
      const fecha = parseFechaUTC(asistencia.fecha);
      if (Number.isNaN(fecha.getTime())) {
        return res.status(400).json({ error: "Una de las fechas de asistencia no es válida." });
      }
      const llave = String(asistencia.idGrupo) + "::" + fecha.toISOString().slice(0, 10);
      if (!gruposParaValidar.has(llave)) gruposParaValidar.set(llave, { idGrupo: asistencia.idGrupo, fecha });
    }
    for (const { idGrupo, fecha } of gruposParaValidar.values()) {
      const registros = asistencias.filter((a) =>
        String(a.idGrupo) === String(idGrupo) && parseFechaUTC(a.fecha).getTime() === fecha.getTime()
      );
      const errorValidacion = await validarAlumnosParaAsistencia(registros, { idGrupo, fecha });
      if (errorValidacion) return res.status(400).json({ error: errorValidacion });
    }

    if (estadoSesion !== undefined && !['programada', 'dada', 'cancelada', 'no_asistio'].includes(estadoSesion)) {
      return res.status(400).json({ error: 'Estado de sesión inválido.' });
    }

    // Agrupar por (grupo, fecha) para actualizar la sesión
    const gruposFechas = new Set();
    asistencias.forEach((a) => {
      gruposFechas.add(`${a.idGrupo}::${a.fecha}`);
    });

    // 1. Upsert de asistencias
    const esAdmin = String(req.user?.rol || "").toLowerCase() === "admin";
    const usuarioRegistro = req.user?.usuario || "admin";
    const ops = asistencias.map((a) => ({
      updateOne: {
        filter: {
          idAlumno: a.idAlumno,
          idGrupo: a.idGrupo,
          fecha: parseFechaUTC(a.fecha),
          tipoRegistro: a.tipoRegistro || 'regular',
        },
        update: {
          $set: {
            // La identidad del profesor y el usuario que registra provienen del JWT,
            // no de campos manipulables del payload enviado por el navegador.
            idProfesor: esAdmin ? (a.idProfesor || "") : String(req.user?.idProfesor || ""),
            estado: a.estado || 'ausente',
            comentario: a.comentario || '',
            horaInicio: a.horaInicio || '',
            horaFin: a.horaFin || '',
            tipoRegistro: a.tipoRegistro || 'regular',
            idGrupoRegular: a.idGrupoRegular || a.idGrupo,
            idReagendacion: a.idReagendacion || '',
            registradoPor: usuarioRegistro,
            updatedAt: new Date(),
          },
          $setOnInsert: {
            createdAt: new Date(),
          },
        },
        upsert: true,
      },
    }));

    const result = await Asistencia.bulkWrite(ops);

    // 2. Actualizar/cerrar la sesión por cada (grupo, fecha)
    for (const clave of gruposFechas) {
      const [idGrupo, fecha] = clave.split('::');
      const grupo = await Grupo.findOne({ IdGrupo: idGrupo }).lean();
      if (!grupo) continue;

      const sesion = await obtenerOCrearSesion(grupo, fecha);

      // Recalcular contadores desde las asistencias guardadas
      const { inicio, fin } = rangoDiaUTC(fecha);
      const asistenciasDelDia = await Asistencia.find({
        idGrupo,
        fecha: { $gte: inicio, $lte: fin },
        tipoRegistro: 'regular',
        estado: { $ne: "cancelado" },
      }).lean();

      const totalPresentes = asistenciasDelDia.filter((a) => a.estado === 'presente').length;
      const totalAusentes = asistenciasDelDia.filter((a) => a.estado === 'ausente').length;
      const totalReagendados = asistenciasDelDia.filter((a) => a.estado === 'reagendado').length;

      sesion.totalAlumnos = asistenciasDelDia.length;
      sesion.totalPresentes = totalPresentes;
      sesion.totalAusentes = totalAusentes;
      sesion.totalReagendados = totalReagendados;

      // Estado de sesión: si el cliente lo manda, lo respetamos; si no, 'dada'
      if (estadoSesion && ['programada', 'dada', 'cancelada', 'no_asistio'].includes(estadoSesion)) {
        sesion.estado = estadoSesion;
      } else if (sesion.estado === 'programada') {
        sesion.estado = 'dada';
      }
      if (sesion.estado === 'cancelada') sesion.canceladoPor = req.user?.usuario || "";

      if (observaciones !== undefined) sesion.observaciones = observaciones;
      sesion.registradoPor = req.user?.usuario || "";

      await sesion.save();

      // Puente con el sistema viejo
      await sincronizarClaseCancelada(sesion, sesion.motivo, sesion.canceladoPor);

      // 3. Vincular cada asistencia a su sesión
      await Asistencia.updateMany(
        { idGrupo, fecha: { $gte: inicio, $lte: fin }, tipoRegistro: 'regular', idSesion: null },
        { $set: { idSesion: sesion._id } }
      );
    }

    res.json({
      ok: true,
      mensaje: 'Asistencias guardadas',
      modificadas: result.modifiedCount,
      insertadas: result.upsertedCount,
    });
  } catch (error) {
    console.error('❌ Error POST /asistencia/guardar:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// GET /alumno/:idAlumno
// Historial de asistencias de un alumno.
// ============================================================
router.get('/alumno/:idAlumno', async (req, res) => {
  try {
    const { idAlumno } = req.params;
    const { desde, hasta, tipoRegistro } = req.query;

    const filtro = { idAlumno };
    if (desde || hasta) {
      filtro.fecha = {};
      if (desde) filtro.fecha.$gte = parseFechaUTC(desde);
      if (hasta) filtro.fecha.$lte = rangoDiaUTC(hasta).fin;
    }
    if (tipoRegistro) filtro.tipoRegistro = tipoRegistro;

    const registros = await Asistencia.find(filtro)
      .sort({ fecha: -1 })
      .populate('idSesion', 'estado idProfesorTitular idProfesorReal idGrupo fecha nombreProfesorReal')
      .lean();
    const asistencias = await filtrarAsistenciasAccesibles(req, registros);

    res.json(asistencias);
  } catch (error) {
    console.error('❌ Error GET /asistencia/alumno/:idAlumno:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// GET /sesion?idGrupo=...&fecha=YYYY-MM-DD
// Obtiene (o crea) la sesión de un grupo en una fecha.
// ============================================================
router.get('/sesion', async (req, res) => {
  try {
    const { idGrupo, fecha } = req.query;
    if (!idGrupo || !fecha) {
      return res.status(400).json({ error: 'idGrupo y fecha son requeridos' });
    }

    const grupo = await Grupo.findOne({ IdGrupo: idGrupo }).lean();
    if (!grupo) {
      return res.status(404).json({ error: `Grupo no encontrado: ${idGrupo}` });
    }
    const sesionExistente = await SesionClase.findOne({
      idGrupo,
      fecha: { $gte: rangoDiaUTC(fecha).inicio, $lt: rangoDiaUTC(fecha).fin },
    }).lean();
    const accesoPermitido = sesionExistente
      ? await puedeAccederSesion(req, sesionExistente)
      : await puedeAccederGrupo(req, idGrupo, fecha);
    if (!accesoPermitido) {
      return res.status(403).json({ error: "No tienes permisos para consultar esta sesión o grupo." });
    }

    const sesion = await obtenerOCrearSesion(grupo, fecha);

    const { inicio, fin } = rangoDiaUTC(fecha);
    const asistencias = await Asistencia.find({
      idSesion: sesion._id,
      fecha: { $gte: inicio, $lte: fin },
    }).lean();

    res.json({ sesion, asistencias });
  } catch (error) {
    console.error('❌ Error GET /asistencia/sesion:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// GET /sesion/:id
// Detalle completo de una sesión, incluyendo alumnos vigentes.
// ============================================================
router.get('/sesion/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'ID de sesión inválido' });
    }

    const sesion = await SesionClase.findById(id).lean();
    if (!sesion) {
      return res.status(404).json({ error: 'Sesión no encontrada' });
    }
    if (!(await puedeAccederSesion(req, sesion))) {
      return res.status(403).json({ error: "No tienes permisos para consultar esta sesión." });
    }

    const grupo = await Grupo.findOne({ IdGrupo: sesion.idGrupo }).lean();
    const inscripciones = await alumnosVigentesEnGrupo(sesion.idGrupo, sesion.fecha);

    const { inicio, fin } = rangoDiaUTC(sesion.fecha.toISOString().split('T')[0]);
    const asistencias = await Asistencia.find({
      idSesion: sesion._id,
      fecha: { $gte: inicio, $lte: fin },
    }).lean();

    const asistMap = {};
    asistencias.forEach((a) => {
      asistMap[a.idAlumno] = a;
    });

    // Alumnos regulares + alumnos en reagendación hacia esta sesión
    const reagendacionesHacia = await Reagendacion.find({
      idSesionDestino: sesion._id,
      estatus: 'reagendado',
    }).lean();

    const alumnos = inscripciones.map((ins) => ({
      idAlumno: ins.idAlumno,
      nombreAlumno: ins.nombreAlumno,
      modalidad: ins.modalidad,
      tipoRegistro: 'regular',
      estado: asistMap[ins.idAlumno]?.estado || 'ausente',
      comentario: asistMap[ins.idAlumno]?.comentario || '',
    }));

    for (const reag of reagendacionesHacia) {
      alumnos.push({
        idAlumno: reag.idAlumno,
        nombreAlumno: reag.nombreAlumno,
        modalidad: reag.modalidad || 'Presencial',
        tipoRegistro: 'reagendacion',
        idReagendacion: reag.ReagendacionId,
        estado: asistMap[reag.idAlumno]?.estado || 'pendiente',
        comentario: asistMap[reag.idAlumno]?.comentario || '',
      });
    }

    res.json({ sesion, grupo, alumnos });
  } catch (error) {
    console.error('❌ Error GET /asistencia/sesion/:id:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// PUT /sesion/:id/lista
// Guarda la lista completa de una sesión (reemplaza lo existente).
// ============================================================
router.put('/sesion/:id/lista', requireRole("admin", "profesor"), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'ID de sesión inválido' });
    }

    const { alumnos, estadoSesion, observaciones } = req.body;

    const sesion = await SesionClase.findById(id);
    if (!sesion) {
      return res.status(404).json({ error: 'Sesión no encontrada' });
    }
    if (!(await puedeAccederSesion(req, sesion))) {
      return res.status(403).json({ error: "No tienes permisos para modificar esta sesión." });
    }
    if (estadoSesion !== undefined && !['programada', 'dada', 'cancelada', 'no_asistio'].includes(estadoSesion)) {
      return res.status(400).json({ error: 'Estado de sesión inválido.' });
    }

    if (alumnos !== undefined) {
      if (!Array.isArray(alumnos)) {
        return res.status(400).json({ error: "La lista de alumnos no es válida." });
      }
      const errorValidacion = await validarAlumnosParaAsistencia(alumnos, {
        idGrupo: sesion.idGrupo,
        fecha: sesion.fecha,
        idSesion: sesion._id,
      });
      if (errorValidacion) return res.status(400).json({ error: errorValidacion });
    }

    const fechaStr = sesion.fecha.toISOString().split('T')[0];
    const { inicio, fin } = rangoDiaUTC(fechaStr);

    // 1. Upsert por alumno
    if (Array.isArray(alumnos) && alumnos.length > 0) {
      const ops = alumnos.map((a) => ({
        updateOne: {
          filter: {
            idAlumno: a.idAlumno,
            idSesion: sesion._id,
          },
          update: {
            $set: {
              idGrupo: sesion.idGrupo,
              idProfesor: sesion.idProfesorReal || sesion.idProfesorTitular,
              fecha: sesion.fecha,
              estado: a.estado || 'ausente',
              comentario: a.comentario || '',
              horaInicio: sesion.horaInicio,
              horaFin: sesion.horaFin,
              tipoRegistro: a.tipoRegistro || 'regular',
              idGrupoRegular: a.idGrupoRegular || sesion.idGrupo,
              idReagendacion: a.idReagendacion || '',
              registradoPor: req.user?.usuario || "",
              updatedAt: new Date(),
            },
            $setOnInsert: { createdAt: new Date() },
          },
          upsert: true,
        },
      }));
      await Asistencia.bulkWrite(ops);

      // 2. Si hubo reagendaciones, marcar asistioAlDestino
      const reagIds = alumnos
        .filter((a) => a.tipoRegistro === 'reagendacion' && a.idReagendacion)
        .map((a) => a.idReagendacion);
      if (reagIds.length > 0) {
        await Reagendacion.updateMany(
          { ReagendacionId: { $in: reagIds } },
          { $set: { asistioAlDestino: true, idSesionDestino: sesion._id } }
        );
      }
    }

    // 3. Recalcular contadores y actualizar estado de la sesión
    const asistenciasDelDia = await Asistencia.find({
      idSesion: sesion._id,
      fecha: { $gte: inicio, $lte: fin },
    }).lean();

    sesion.totalAlumnos = asistenciasDelDia.length;
    sesion.totalPresentes = asistenciasDelDia.filter((a) => a.estado === 'presente').length;
    sesion.totalAusentes = asistenciasDelDia.filter((a) => a.estado === 'ausente').length;
    sesion.totalReagendados = asistenciasDelDia.filter((a) => a.estado === 'reagendado').length;

    if (estadoSesion && ['programada', 'dada', 'cancelada', 'no_asistio'].includes(estadoSesion)) {
      sesion.estado = estadoSesion;
    } else if (sesion.estado === 'programada') {
      sesion.estado = 'dada';
    }
    if (sesion.estado === 'cancelada') sesion.canceladoPor = req.user?.usuario || "";
    if (observaciones !== undefined) sesion.observaciones = observaciones;
    sesion.registradoPor = req.user?.usuario || "";

    await sesion.save();

    // Puente con el sistema viejo
    await sincronizarClaseCancelada(sesion, sesion.motivo, sesion.canceladoPor);

    res.json({ ok: true, sesion });
  } catch (error) {
    console.error('❌ Error PUT /asistencia/sesion/:id/lista:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// PATCH /sesion/:id/estado
// Cambia el estado de la sesión (dada / cancelada / no_asistio).
// ============================================================
router.patch('/sesion/:id/estado', requireRole("admin", "profesor"), async (req, res) => {
  try {
    const { id } = req.params;
    const { estado, motivo, observaciones } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'ID de sesión inválido' });
    }
    if (!['programada', 'dada', 'cancelada', 'no_asistio'].includes(estado)) {
      return res.status(400).json({ error: 'Estado inválido' });
    }

    const sesion = await SesionClase.findById(id);
    if (!sesion) return res.status(404).json({ error: 'Sesión no encontrada' });
    if (!(await puedeAccederSesion(req, sesion))) {
      return res.status(403).json({ error: "No tienes permisos para modificar esta sesión." });
    }

    sesion.estado = estado;
    if (motivo !== undefined) sesion.motivo = motivo;
    if (estado === 'cancelada') sesion.canceladoPor = req.user?.usuario || ''; 
    if (observaciones !== undefined) sesion.observaciones = observaciones;
    sesion.registradoPor = req.user?.usuario || ''; 

    await sesion.save();

    // Puente con el sistema viejo (calendario y notificaciones)
    await sincronizarClaseCancelada(sesion, motivo, sesion.canceladoPor);

    res.json({ ok: true, sesion });
  } catch (error) {
    console.error('❌ Error PATCH /asistencia/sesion/:id/estado:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// PATCH /sesion/:id/sustituto
// Cambia el profesor REAL de UNA sesión (sustituto de un día).
// No afecta al Grupo.
// ============================================================
router.patch('/sesion/:id/sustituto', requireRole("admin"), async (req, res) => {
  try {
    const { id } = req.params;
    const { idProfesorReal, nombreProfesorReal, motivoSustitucion } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'ID de sesión inválido' });
    }
    if (!idProfesorReal) {
      return res.status(400).json({ error: 'idProfesorReal es requerido' });
    }

    const sesion = await SesionClase.findById(id);
    if (!sesion) return res.status(404).json({ error: 'Sesión no encontrada' });

    sesion.idProfesorReal = idProfesorReal;
    sesion.nombreProfesorReal = nombreProfesorReal || '';
    sesion.esSustitucion = idProfesorReal !== sesion.idProfesorTitular;
    sesion.motivoSustitucion = motivoSustitucion || '';

    await sesion.save();
    res.json({ ok: true, sesion });
  } catch (error) {
    console.error('❌ Error PATCH /asistencia/sesion/:id/sustituto:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// GET /grupo/:grupoId
// Historial de sesiones de un grupo (con filtro de fechas opcional).
// ============================================================
router.get('/grupo/:grupoId', async (req, res) => {
  try {
    const { grupoId } = req.params;
    const { desde, hasta, estado } = req.query;
    if (!(await puedeAccederGrupo(req, grupoId))) {
      return res.status(403).json({ error: "No tienes permisos para consultar este grupo." });
    }

    const filtro = { idGrupo: grupoId };
    if (desde || hasta) {
      filtro.fecha = {};
      if (desde) filtro.fecha.$gte = parseFechaUTC(desde);
      if (hasta) filtro.fecha.$lte = rangoDiaUTC(hasta).fin;
    }
    if (estado) filtro.estado = estado;

    const sesiones = await SesionClase.find(filtro).sort({ fecha: -1 }).lean();
    res.json(sesiones);
  } catch (error) {
    console.error('❌ Error GET /asistencia/grupo/:grupoId:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// GET /reportes/alumno/:idAlumno
// Timeline del alumno: cada clase, estado, si fue reagendación, profe.
// ============================================================
router.get('/reportes/alumno/:idAlumno', async (req, res) => {
  try {
    const { idAlumno } = req.params;
    const { desde, hasta } = req.query;

    const filtro = { idAlumno };
    if (desde || hasta) {
      filtro.fecha = {};
      if (desde) filtro.fecha.$gte = parseFechaUTC(desde);
      if (hasta) filtro.fecha.$lte = rangoDiaUTC(hasta).fin;
    }

    const registros = await Asistencia.find(filtro)
      .sort({ fecha: -1 })
      .populate('idSesion', 'estado idProfesorTitular idProfesorReal idGrupo fecha nombreProfesorReal esSustitucion')
      .lean();
    const asistencias = await filtrarAsistenciasAccesibles(req, registros);

    // Traer solo reagendaciones del alumno vinculadas al profesor que consulta.
    const reagendacionesCandidatas = await Reagendacion.find({ idAlumno })
      .sort({ fechaHoraOriginal: -1 })
      .lean();
    const reagendaciones = String(req.user?.rol || "").toLowerCase() === "admin"
      ? reagendacionesCandidatas
      : (await Promise.all(
          reagendacionesCandidatas.map(async (reag) =>
            (await puedeAccederReagendacion(req, reag)) ? reag : null
          )
        )).filter(Boolean);

    const reagPorFecha = {};
    reagendaciones.forEach((r) => {
      if (r.fechaHoraOriginal) {
        const key = fechaCalendarioMexico(r.fechaHoraOriginal);
        reagPorFecha[key] = r;
      }
    });

    const timeline = asistencias.map((a) => {
      const fechaStr = new Date(a.fecha).toISOString().split('T')[0];
      return {
        fecha: fechaStr,
        idGrupo: a.idGrupo,
        idGrupoRegular: a.idGrupoRegular || a.idGrupo,
        tipoRegistro: a.tipoRegistro,
        estado: a.estado,
        comentario: a.comentario,
        horaInicio: a.horaInicio,
        horaFin: a.horaFin,
        estadoSesion: a.idSesion?.estado || 'desconocido',
        profesorReal: a.idSesion?.nombreProfesorReal || '',
        esSustitucion: a.idSesion?.esSustitucion || false,
        reagendacion: reagPorFecha[fechaStr] || null,
      };
    });

    // Totales
    const asistenciasContables = asistencias.filter((a) => a.estado !== "cancelado");
    const totales = {
      total: asistenciasContables.length,
      presentes: asistenciasContables.filter((a) => a.estado === 'presente').length,
      ausentes: asistenciasContables.filter((a) => a.estado === 'ausente').length,
      justificados: asistenciasContables.filter((a) => a.estado === 'justificado').length,
      retardos: asistenciasContables.filter((a) => a.estado === 'retardo').length,
      reagendados: asistenciasContables.filter((a) => a.estado === 'reagendado').length,
    };

    res.json({ timeline, totales });
  } catch (error) {
    console.error('❌ Error GET /asistencia/reportes/alumno/:id:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// GET /reportes/grupo/:grupoId
// Matriz alumno × fecha para un grupo en un rango.
// ============================================================
router.get('/reportes/grupo/:grupoId', async (req, res) => {
  try {
    const { grupoId } = req.params;
    const { desde, hasta } = req.query;
    if (!(await puedeAccederGrupo(req, grupoId))) {
      return res.status(403).json({ error: "No tienes permisos para consultar este grupo." });
    }

    const filtro = { idGrupo: grupoId };
    if (desde || hasta) {
      filtro.fecha = {};
      if (desde) filtro.fecha.$gte = parseFechaUTC(desde);
      if (hasta) filtro.fecha.$lte = rangoDiaUTC(hasta).fin;
    }

    const asistencias = await Asistencia.find({ ...filtro, tipoRegistro: 'regular', estado: { $ne: "cancelado" } })
      .sort({ fecha: 1 })
      .lean();

    // Fechas únicas
    const fechas = [...new Set(asistencias.map((a) => new Date(a.fecha).toISOString().split('T')[0]))];

    // Alumnos únicos
    const alumnosMap = {};
    asistencias.forEach((a) => {
      if (!alumnosMap[a.idAlumno]) {
        alumnosMap[a.idAlumno] = { idAlumno: a.idAlumno, asistencias: {} };
      }
      const fechaStr = new Date(a.fecha).toISOString().split('T')[0];
      alumnosMap[a.idAlumno].asistencias[fechaStr] = a.estado;
    });

    const alumnos = Object.values(alumnosMap);

    res.json({ fechas, alumnos });
  } catch (error) {
    console.error('❌ Error GET /asistencia/reportes/grupo/:id:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// GET /reportes/profesor/:idProfesor
// Resumen: clases dadas/canceladas/no_asistio + horas trabajadas.
// ============================================================
router.get('/reportes/profesor/:idProfesor', async (req, res) => {
  try {
    const { idProfesor } = req.params;
    const { desde, hasta } = req.query;
    if (String(req.user?.rol || "").toLowerCase() !== "admin" &&
        String(req.user?.idProfesor || "") !== String(idProfesor)) {
      return res.status(403).json({ error: "Solo puedes consultar tu propio reporte de asistencia." });
    }

    const filtro = { idProfesorReal: idProfesor };
    if (desde || hasta) {
      filtro.fecha = {};
      if (desde) filtro.fecha.$gte = parseFechaUTC(desde);
      if (hasta) filtro.fecha.$lte = rangoDiaUTC(hasta).fin;
    }

    const sesiones = await SesionClase.find(filtro).sort({ fecha: -1 }).lean();

    const dadas = sesiones.filter((s) => s.estado === 'dada');
    const canceladas = sesiones.filter((s) => s.estado === 'cancelada');
    const noAsistio = sesiones.filter((s) => s.estado === 'no_asistio');

    // Calcular horas trabajadas (solo en 'dada')
    let minutosTotales = 0;
    dadas.forEach((s) => {
      if (!s.horaInicio || !s.horaFin) return;
      const [h1, m1] = s.horaInicio.split(':').map(Number);
      const [h2, m2] = s.horaFin.split(':').map(Number);
      minutosTotales += (h2 * 60 + m2) - (h1 * 60 + m1);
    });
    const horasTrabajadas = Math.round((minutosTotales / 60) * 100) / 100;

    res.json({
      totalSesiones: sesiones.length,
      dadas: dadas.length,
      canceladas: canceladas.length,
      noAsistio: noAsistio.length,
      horasTrabajadas,
      sesiones,
    });
  } catch (error) {
    console.error('❌ Error GET /asistencia/reportes/profesor/:id:', error);
    res.status(500).json({ error: error.message });
  }
});

export default router;