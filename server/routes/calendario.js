import express from "express";
import Grupo from "../models/Grupo.js";
import Inscripcion from "../models/Inscripcion.js";
import Reagendacion from "../models/Reagendacion.js";
import ClaseCancelada from "../models/ClaseCancelada.js";
import Profesor from "../models/Profesor.js";
import Curso from "../models/Curso.js";
import { extraerFecha } from "../utils/parseFechas.js";
import { parseFechaHoraMexico, parseFechaCalendario, fechaHoyCalendarioMexico, horaMexico, diaSemanaMexico, fechaCalendarioMexico } from "../utils/fechasCalendario.js";
import { obtenerAsignacionProfesorEnFecha } from "../utils/asignacionesProfesor.js";

const router = express.Router();

const normalizar = (valor) => String(valor || "").trim().toUpperCase();

const idReagendacion = (r) => String(r.ReagendacionId || r._id || "");

const limpiarFecha = (valor) => {
  if (!valor) return "";
  const fecha = new Date(valor);
  if (!isNaN(fecha.getTime())) return fecha.toISOString();
  return String(valor);
};

const parseFechaFlexible = (valor) => {
  if (!valor) return null;

  const texto = String(valor).trim();
  const matchSql = texto.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/);
  if (matchSql && !/(Z|[+-]\d{2}:?\d{2})$/i.test(texto)) {
    return parseFechaHoraMexico(texto);
  }
  const directa = new Date(valor);
  if (!isNaN(directa.getTime())) return directa;

  const matchRaro = String(valor).match(
    /([A-Za-z]{3}\s[A-Za-z]{3}\s\d{1,2}\s\d{4}).*?(\d{1,2}:\d{2})$/
  );

  if (matchRaro) {
    const [ , mesTexto, diaTexto, anioTexto ] = matchRaro[1].split(/\s+/);
    const meses = {
      Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06",
      Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12",
    };
    const mes = meses[mesTexto];
    if (mes && anioTexto && diaTexto) {
      return parseFechaHoraMexico(`${anioTexto}-${mes}-${diaTexto.padStart(2, "0")}T${matchRaro[2]}`);
    }
  }

  return null;
};

const obtenerHoraDesdeFecha = (valor) => {
  const fecha = parseFechaFlexible(valor);
  if (!fecha) return "";

  return horaMexico(fecha);
};

const obtenerDiaDesdeFecha = (valor) => {
  const fecha = parseFechaFlexible(valor);
  if (!fecha) return "";

  return diaSemanaMexico(fecha);
};

// Calcular hora de fin basada en duración
const calcularHoraFin = (horaInicio, duracion) => {
  if (!horaInicio || !duracion) return "";
  
  const [horas, minutos] = String(horaInicio).split(":").map(Number);
  if (isNaN(horas) || isNaN(minutos)) return "";
  
  const duracionStr = String(duracion).toLowerCase().trim();
  let totalMinutos = 0;
  
  const matchHoras = duracionStr.match(/(\d+(?:\.\d+)?)\s*horas?/);
  if (matchHoras) {
    totalMinutos += Number(matchHoras[1]) * 60;
  }
  
  const matchMinutos = duracionStr.match(/(\d+)\s*min/);
  if (matchMinutos) {
    totalMinutos += Number(matchMinutos[1]);
  }
  
  if (totalMinutos === 0) totalMinutos = 120; // Default 2 horas
  
  let horaFin = horas;
  let minutoFin = minutos + totalMinutos;
  
  while (minutoFin >= 60) {
    horaFin += 1;
    minutoFin -= 60;
  }
  
  return `${String(horaFin).padStart(2, "0")}:${String(minutoFin).padStart(2, "0")}`;
};

router.get("/", async (req, res) => {
  try {
    const esAdmin = String(req.user?.rol || "").toLowerCase() === "admin";
    const idProfesorUsuario = String(req.user?.idProfesor || "").trim();
    if (!esAdmin && !idProfesorUsuario) {
      return res.status(403).json({ error: "La cuenta de profesor no tiene un profesor vinculado." });
    }

    const todosLosGrupos = await Grupo.find().lean();
    const gruposActivos = todosLosGrupos.filter(
      (grupo) => String(grupo.Estatus || "Activo").toLowerCase() === "activo"
    );
    const fechaActual = parseFechaCalendario(fechaHoyCalendarioMexico());
    const gruposRaw = esAdmin
      ? todosLosGrupos
      : gruposActivos.filter((grupo) =>
          obtenerAsignacionProfesorEnFecha(grupo, fechaActual)?.idProfesor === idProfesorUsuario
        );
    const inscripcionesRaw = await Inscripcion.find().lean();
    const reagendacionesTodas = await Reagendacion.find({ estatus: "reagendado" }).lean();
    const reagendacionesRaw = reagendacionesTodas.filter((r) => {
      if (String(r.tipoReagendacion || "temporal").trim().toLowerCase() === "permanente") {
        return false;
      }
      return esAdmin ||
        String(r.idProfesorOriginal || "") === idProfesorUsuario ||
        String(r.idProfesorNuevo || "") === idProfesorUsuario;
    });
    const clasesCanceladasRaw = await ClaseCancelada.find({ estatus: "activa" }).lean();
    const profesoresRaw = await Profesor.find().lean();
    const cursosRaw = await Curso.find().lean();

    const gruposMap = new Map();
    const profesoresMap = new Map();
    const profesoresNombreMap = new Map();
    const cursosMap = new Map();
    const cursosNombreMap = new Map();
    
    const clasesCanceladasMap = new Map();
    for (const cancelacion of clasesCanceladasRaw) {
      const fechaStr = extraerFecha(cancelacion.fecha);
      if (!fechaStr) continue;
      const key = `${normalizar(cancelacion.idGrupo)}|${fechaStr}`;
      clasesCanceladasMap.set(key, true);
    }

    for (const profesor of profesoresRaw) {
      const idProfesor = profesor.idProfesor || profesor.IdProfesor || "";
      const nombreProfesor = profesor.nombre || profesor.nombreProfesor || "";

      if (idProfesor) {
        profesoresMap.set(normalizar(idProfesor), profesor);
      }

      if (nombreProfesor) {
        profesoresNombreMap.set(normalizar(nombreProfesor), profesor);
      }
    }

    for (const curso of cursosRaw) {
      const idCurso = curso.idCurso || curso.IdCurso || "";
      const nombreCurso = curso.nombreCurso || curso.nombre || "";

      if (idCurso) {
        cursosMap.set(normalizar(idCurso), curso);
      }
      if (nombreCurso) {
        cursosNombreMap.set(normalizar(nombreCurso), curso);
      }
    }

    for (const grupo of todosLosGrupos) {
      const key = normalizar(grupo.IdGrupo || grupo.idGrupo || grupo.GrupoId);
      if (key && !gruposMap.has(key)) {
        gruposMap.set(key, grupo);
      }
    }

    const grupos = gruposRaw;

    const resolverProfesor = ({ idProfesor, nombreProfesor }) => {
      const profesorPorId = profesoresMap.get(normalizar(idProfesor || ""));
      if (profesorPorId?.nombre) {
        return profesorPorId;
      }

      const profesorPorNombre = profesoresNombreMap.get(
        normalizar(nombreProfesor || "")
      );
      if (profesorPorNombre?.nombre) {
        return profesorPorNombre;
      }

      return null;
    };

    const obtenerNombreProfesorCompleto = ({ idProfesor, nombreProfesor }) => {
      const profesor = resolverProfesor({ idProfesor, nombreProfesor });
      return profesor?.nombre || nombreProfesor || "";
    };

    const profesorEstaActivo = ({ idProfesor, nombreProfesor }) => {
      const sinProfesor =
        !String(nombreProfesor || "").trim() && !String(idProfesor || "").trim();
      if (sinProfesor) return false;

      const profesor = resolverProfesor({ idProfesor, nombreProfesor });
      if (!profesor) return true;
      return String(profesor.estatus || "Activo").toLowerCase() === "activo";
    };

    const resolverCurso = ({ idCurso, nombreCurso }) => {
      const porId = cursosMap.get(normalizar(idCurso || ""));
      if (porId) return porId;
      const porNombre = cursosNombreMap.get(normalizar(nombreCurso || ""));
      if (porNombre) return porNombre;
      return null;
    };

    const cursoEstaActivo = ({ idCurso, nombreCurso }) => {
      const sinCurso =
        !String(nombreCurso || "").trim() && !String(idCurso || "").trim();
      if (sinCurso) return false;

      const curso = resolverCurso({ idCurso, nombreCurso });
      if (!curso) return true;
      return String(curso.estatus || "Activo").toLowerCase() === "activo";
    };

    let clasesBase = grupos.map((grupo) => {
      const grupoKey = normalizar(
        grupo.IdGrupo || grupo.idGrupo || grupo.GrupoId
      );

      const asignacionProfesorActual = obtenerAsignacionProfesorEnFecha(grupo, fechaActual);
      const idProfesorGrupo = asignacionProfesorActual?.idProfesor ||
        grupo.idProfesor || grupo.IdProfesor || grupo.profesorId || "";
      const nombreProfesorGrupo = asignacionProfesorActual?.nombreProfesor || grupo.nombreProfesor || "";

      const nombreProfesorCompleto = obtenerNombreProfesorCompleto({
        idProfesor: idProfesorGrupo,
        nombreProfesor: nombreProfesorGrupo,
      });

      const profesorActivo = profesorEstaActivo({
        idProfesor: idProfesorGrupo,
        nombreProfesor: nombreProfesorGrupo,
      });

      const cursoActivo = cursoEstaActivo({
        idCurso: grupo.idCurso || grupo.IdCurso || "",
        nombreCurso: grupo.nombreCurso,
      });

      const alumnosBase = inscripcionesRaw
        .filter((ins) => {
          const estatus = String(ins.estatus || "").trim().toLowerCase();
          if (["baja", "inactiva"].includes(estatus)) return false;
          if (!["activa", "active", "finalizada"].includes(estatus)) return false;

          const grupoInscripcion = normalizar(
            ins.GrupoId || ins.grupoId || ins.idGrupo || ins.IdGrupo
          );

          return grupoInscripcion === grupoKey;
        })
        .map((a) => ({
          idAlumno: a.idAlumno || a.id_alumno || "",
          nombreAlumno: a.nombreAlumno || a.nombre || a.Alumno || "",
          modalidad: a.modalidad || "Presencial",
          comentarios: a.comentarios || "",
          grupoIdInscripcion:
            grupo.IdGrupo || grupo.idGrupo || grupo.GrupoId || "",
          inscripcionCreadaEn: a.fechaInscripcion || a.createdAt || a.updatedAt || null,
          reagendacion: null,
        }));

      const alumnosOrigen = reagendacionesRaw
        .filter((r) => {
          const grupoOrigen = normalizar(r.idGrupoOrigen);
          return grupoOrigen === grupoKey;
        })
        .map((r) => {
          const grupoNuevo = gruposMap.get(
            normalizar(
              r.idGrupoNuevo || r.IdgrupoNuevo || r.IdGrupoNuevo || ""
            )
          );

          const grupoOrigenIns =
        r.idGrupoOrigen ||
        r.IdgrupoOrigen ||
        r.IdGrupoOrigen ||
        "";
          const insOrigenAlumno = inscripcionesRaw.find(
            (ins) =>
              normalizar(ins.idAlumno || ins.id_alumno || "") ===
                normalizar(r.idAlumno || "") &&
              normalizar(
                ins.GrupoId || ins.grupoId || ins.idGrupo || ins.IdGrupo || ""
              ) === normalizar(grupoOrigenIns)
          );

          return {
            idAlumno: r.idAlumno || "",
            nombreAlumno: r.nombreAlumno || "",
            modalidad: insOrigenAlumno?.modalidad || r.modalidad || "Presencial",
            comentarios: insOrigenAlumno?.comentarios || "",
            grupoIdInscripcion: grupoOrigenIns,
            reagendacion: {
              tipo: "origen",
              reagendacionId: idReagendacion(r),
              comentario: r.comentario || r.comentarios || "",
              fechaHoraOriginal: r.fechaHoraOriginal ? new Date(r.fechaHoraOriginal).toISOString() : "",
              fechaHoraNueva: r.fechaHoraNueva ? new Date(r.fechaHoraNueva).toISOString() : "",
              horaClaseNueva:
                (grupoNuevo &&
                  (grupoNuevo.horaClase || grupoNuevo["horaClase "])) ||
                obtenerHoraDesdeFecha(r.fechaHoraNueva) ||
                "",
            },
          };
        });

      const alumnosMap = new Map();

      for (const alumno of alumnosBase) {
        alumnosMap.set(normalizar(alumno.idAlumno), alumno);
      }

      for (const alumno of alumnosOrigen) {
        const keyAlumno = normalizar(alumno.idAlumno);

        if (alumnosMap.has(keyAlumno)) {
          const existente = alumnosMap.get(keyAlumno);
          alumnosMap.set(keyAlumno, {
            ...existente,
            reagendacion: alumno.reagendacion,
          });
        } else {
          alumnosMap.set(keyAlumno, alumno);
        }
      }

      const alumnos = Array.from(alumnosMap.values());

      const horaInicio = grupo.horaClase || grupo["horaClase "] || "";
      const duracion = grupo.duracionClase || "2 horas";
      const horaFin = calcularHoraFin(horaInicio, duracion);

      return {
        tipo: "base",
        idGrupo: grupo.IdGrupo || grupo.idGrupo || grupo.GrupoId,
        nombreCurso: grupo.nombreCurso,
        diaClase: grupo.diaClase || "",
        horaClase: horaInicio,
        horaFin: horaFin,
        duracion: duracion,
        fechaCreacion: grupo.fechaCreacion || null,
        comentarioGrupo: grupo.comentario || grupo.comentarioGrupo || "",
        idCurso: grupo.idCurso || grupo.IdCurso || "",
        cursoActivo: cursoActivo,
        idProfesor: idProfesorGrupo,
        nombreProfesor: nombreProfesorCompleto,
        profesorActivo: profesorActivo,
        capacidadMaxima: grupo.CapacidadMaxima,
        alumnosInscritos: alumnos.length,
        alumnos,
        estatus: grupo.Estatus,
      };
    });

    const reagendacionesAgrupadas = {};

    for (const r of reagendacionesRaw) {
      const idGrupoNuevo = r.idGrupoNuevo || "";

      const grupoNuevo = gruposMap.get(normalizar(idGrupoNuevo));
      
      const fechaNuevaObj = r.fechaHoraNueva ? new Date(r.fechaHoraNueva) : null;
      
      const idProfesorNuevo =
        r.idProfesorNuevo ||
        r.IdProfesorNuevo ||
        (grupoNuevo &&
          (grupoNuevo.idProfesor ||
            grupoNuevo.IdProfesor ||
            grupoNuevo.profesorId)) ||
        "";

      const nombreProfesorNuevo = obtenerNombreProfesorCompleto({
        idProfesor: idProfesorNuevo,
        nombreProfesor:
          r.profesorNuevo || (grupoNuevo && grupoNuevo.nombreProfesor) || "",
      });

      const horaClaseNueva =
        (grupoNuevo &&
          (grupoNuevo.horaClase || grupoNuevo["horaClase "])) ||
        (fechaNuevaObj && !isNaN(fechaNuevaObj.getTime())
          ? horaMexico(fechaNuevaObj)
          : "") ||
        "";

      const diaClaseNueva =
        (grupoNuevo && grupoNuevo.diaClase) ||
        (fechaNuevaObj && !isNaN(fechaNuevaObj.getTime())
          ? diaSemanaMexico(fechaNuevaObj)
          : "") ||
        "";

      const fechaKey =
        fechaNuevaObj && !isNaN(fechaNuevaObj.getTime())
          ? fechaCalendarioMexico(fechaNuevaObj)
          : "";

      const key = `${normalizar(idGrupoNuevo)}|${fechaKey}|${horaClaseNueva}`;

      // 🔥 RESOLVER NOMBRE DEL PROFESOR ORIGINAL (si es un ID, buscar en profesoresMap)
      let profesorOriginalNombre = r.profesorOriginal || '';
      if (profesorOriginalNombre && profesoresMap.has(normalizar(profesorOriginalNombre))) {
        const profesor = profesoresMap.get(normalizar(profesorOriginalNombre));
        if (profesor && profesor.nombre) {
          profesorOriginalNombre = profesor.nombre;
        }
      }

      if (!reagendacionesAgrupadas[key]) {
        const reagendacionId = idReagendacion(r);
        reagendacionesAgrupadas[key] = {
          tipo: "reagendacion",
          idGrupo:
            idGrupoNuevo ||
            `REAGENDACION_${Object.keys(reagendacionesAgrupadas).length}`,
          nombreCurso:
            r.nombreCurso || (grupoNuevo && grupoNuevo.nombreCurso) || "",
          diaClase: diaClaseNueva,
          horaClase: horaClaseNueva,
          comentarioGrupo:
            (grupoNuevo &&
              (grupoNuevo.comentario || grupoNuevo.comentarioGrupo)) ||
            "",
          idProfesor: idProfesorNuevo,
          nombreProfesor: nombreProfesorNuevo,
          capacidadMaxima: (grupoNuevo && grupoNuevo.CapacidadMaxima) || 8,
          alumnos: [],
          reagendacionIds: [],
          reagendacionId: reagendacionId,
          idGrupoOrigen:
            r.idGrupoOrigen ||
            r.IdgrupoOrigen ||
            r.IdGrupoOrigen ||
            "",
          estatus: "Reagendado",
          esVirtual: !grupoNuevo,
          modalidad: r.modalidad || "Presencial",
          duracion: r.duracion || "2 horas",
          fechaHoraNueva: r.fechaHoraNueva ? new Date(r.fechaHoraNueva).toISOString() : null,
          profesorOriginal: profesorOriginalNombre, // 🔥 NOMBRE DEL PROFESOR ORIGINAL (resuelto)
        };
      }

      const reagendacionId = idReagendacion(r);
      if (
        reagendacionId &&
        !reagendacionesAgrupadas[key].reagendacionIds.includes(reagendacionId)
      ) {
        reagendacionesAgrupadas[key].reagendacionIds.push(reagendacionId);
        if (!reagendacionesAgrupadas[key].reagendacionId) {
          reagendacionesAgrupadas[key].reagendacionId = reagendacionId;
        }
      }

      const grupoOrigen = gruposMap.get(
        normalizar(r.idGrupoOrigen || "")
      );

      const idProfesorOriginal =
        r.idProfesorOriginal ||
        r.IdProfesorOriginal ||
        (grupoOrigen &&
          (grupoOrigen.idProfesor ||
            grupoOrigen.IdProfesor ||
            grupoOrigen.profesorId)) ||
        "";

      const grupoOrigenIns =
        r.idGrupoOrigen ||
        r.IdgrupoOrigen ||
        r.IdGrupoOrigen ||
        "";
      const insOrigen = inscripcionesRaw.find(
        (ins) =>
          normalizar(ins.idAlumno || ins.id_alumno || "") ===
            normalizar(r.idAlumno || "") &&
          normalizar(
            ins.GrupoId || ins.grupoId || ins.idGrupo || ins.IdGrupo || ""
          ) === normalizar(grupoOrigenIns)
      );

      reagendacionesAgrupadas[key].alumnos.push({
        idAlumno: r.idAlumno || "",
        nombreAlumno: r.nombreAlumno || "",
        modalidad: r.modalidad || "Presencial",
        comentarios: insOrigen?.comentarios || "",
        grupoIdInscripcion: grupoOrigenIns,
        reagendacion: {
          tipo: "destino",
          reagendacionId,
          comentario: r.comentario || r.comentarios || "",
          fechaHoraOriginal: r.fechaHoraOriginal ? new Date(r.fechaHoraOriginal).toISOString() : "",
          fechaHoraNueva: r.fechaHoraNueva ? new Date(r.fechaHoraNueva).toISOString() : "",
          idProfesorOriginal: idProfesorOriginal,
          horaClaseOriginal:
            (grupoOrigen &&
              (grupoOrigen.horaClase || grupoOrigen["horaClase "])) ||
            (r.fechaHoraOriginal
              ? horaMexico(r.fechaHoraOriginal)
              : "") ||
            "",
        },
      });
    }

    let clasesReagendadas = Object.values(reagendacionesAgrupadas).map(
      (grupo) => ({
        ...grupo,
        alumnosInscritos: grupo.alumnos.length,
        tipoReagendacionClase: "destino",
        modalidad: grupo.modalidad || "Presencial",
        profesorOriginal: grupo.profesorOriginal || '',
      })
    );

    // ============================================================
    // 🔥 FILTRO POR PROFESOR
    // ============================================================
    const profesorId = req.query.profesor;
    if (profesorId) {
      clasesBase = clasesBase.filter(
        (c) => 
          c.idProfesor === profesorId || 
          c.nombreProfesor === profesorId ||
          c.nombreProfesor?.toLowerCase() === profesorId.toLowerCase()
      );
      
      clasesReagendadas = clasesReagendadas.filter(
        (c) => 
          c.idProfesor === profesorId || 
          c.nombreProfesor === profesorId ||
          c.nombreProfesor?.toLowerCase() === profesorId.toLowerCase()
      );
    }

    res.json({
      clasesBase,
      reagendaciones: clasesReagendadas,
      clasesCanceladas: clasesCanceladasRaw.map((cancelacion) => ({
        grupoId: cancelacion.idGrupo,
        fecha: extraerFecha(cancelacion.fecha),
        claseCanceladaId: cancelacion.claseCanceladaId,
        motivo: cancelacion.motivo || "",
      })),
    });
  } catch (error) {
    console.error("Error al construir calendario:", error);
    res.status(500).json({ error: "Error al construir calendario" });
  }
});

export default router;