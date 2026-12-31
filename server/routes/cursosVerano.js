import express from "express";
import CursoVerano from "../models/CursoVerano.js";
import AsignacionProfesorVerano from "../models/AsignacionProfesorVerano.js";
import InscripcionVerano from "../models/InscripcionVerano.js";
import { parseFechaCalendario } from "../utils/fechasCalendario.js";
import Profesor from "../models/Profesor.js";
import Counter from "../models/Counter.js";
import { generarId } from "../utils/generarId.js";

const router = express.Router();

// Asegura que el contador arranque después del último ID ya existente.
async function generarIdCursoVeranoSeguro() {
  const cursos = await CursoVerano.find().select("idCursoVerano").lean();
  let maxActual = 0;
  for (const curso of cursos) {
    const match = String(curso.idCursoVerano || "").match(/(\\d+)\\s*$/);
    if (match) maxActual = Math.max(maxActual, parseInt(match[1], 10));
  }

  await Counter.findOneAndUpdate(
    { nombre: "cursoVerano" },
    { $max: { secuencia: maxActual } },
    { upsert: true }
  );

  return generarId("cursoVerano");
}

// ============================================================
// CURSOS
// ============================================================

router.get("/", async (req, res) => {
  try {
    const cursos = await CursoVerano.find().sort({ año: -1, fechaInicio: -1 });
    res.json(cursos);
  } catch (error) {
    console.error("❌ GET /cursosVerano:", error);
    res.status(500).json({ error: error.message });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const curso = await CursoVerano.findOne({ idCursoVerano: id });
    if (!curso) {
      return res.status(404).json({ error: "Curso no encontrado" });
    }
    res.json(curso);
  } catch (error) {
    console.error("❌ GET /cursosVerano/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

router.post("/", async (req, res) => {
  try {
    const idCursoVerano = await generarIdCursoVeranoSeguro();
    const nuevoCurso = new CursoVerano({
      ...req.body,
      idCursoVerano,
    });
    await nuevoCurso.save();
    res.status(201).json(nuevoCurso);
  } catch (error) {
    console.error("❌ POST /cursosVerano:", error);
    res.status(500).json({ error: error.message });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const curso = await CursoVerano.findOneAndUpdate(
      { idCursoVerano: id },
      req.body,
      { new: true }
    );
    if (!curso) {
      return res.status(404).json({ error: "Curso no encontrado" });
    }
    res.json(curso);
  } catch (error) {
    console.error("❌ PUT /cursosVerano/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

router.patch("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { estatus } = req.body;
    const curso = await CursoVerano.findOneAndUpdate(
      { idCursoVerano: id },
      { estatus },
      { new: true }
    );
    if (!curso) {
      return res.status(404).json({ error: "Curso no encontrado" });
    }
    res.json(curso);
  } catch (error) {
    console.error("❌ PATCH /cursosVerano/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const inscripciones = await InscripcionVerano.find({ idCursoVerano: id });
    if (inscripciones.length > 0) {
      return res.status(400).json({ error: "No se puede eliminar un curso con alumnos inscritos" });
    }
    const curso = await CursoVerano.findOneAndDelete({ idCursoVerano: id });
    if (!curso) {
      return res.status(404).json({ error: "Curso no encontrado" });
    }
    res.json({ ok: true, mensaje: "Curso eliminado" });
  } catch (error) {
    console.error("❌ DELETE /cursosVerano/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// ASIGNACIONES DE PROFESORES
// ============================================================

router.get("/:id/asignaciones", async (req, res) => {
  try {
    const { id } = req.params;
    const asignaciones = await AsignacionProfesorVerano.find({ idCursoVerano: id });
    res.json(asignaciones);
  } catch (error) {
    console.error("❌ GET /cursosVerano/:id/asignaciones:", error);
    res.status(500).json({ error: error.message });
  }
});

router.post("/asignaciones", async (req, res) => {
  try {
    const nuevaAsignacion = new AsignacionProfesorVerano(req.body);
    await nuevaAsignacion.save();
    res.status(201).json(nuevaAsignacion);
  } catch (error) {
    console.error("❌ POST /cursosVerano/asignaciones:", error);
    res.status(500).json({ error: error.message });
  }
});

router.put("/asignaciones/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const asignacion = await AsignacionProfesorVerano.findByIdAndUpdate(
      id,
      req.body,
      { new: true }
    );
    if (!asignacion) {
      return res.status(404).json({ error: "Asignación no encontrada" });
    }
    res.json(asignacion);
  } catch (error) {
    console.error("❌ PUT /cursosVerano/asignaciones/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

router.delete("/asignaciones/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const asignacion = await AsignacionProfesorVerano.findByIdAndDelete(id);
    if (!asignacion) {
      return res.status(404).json({ error: "Asignación no encontrada" });
    }
    res.json({ ok: true, mensaje: "Asignación eliminada" });
  } catch (error) {
    console.error("❌ DELETE /cursosVerano/asignaciones/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// INSCRIPCIONES
// ============================================================

router.get("/:id/inscripciones", async (req, res) => {
  try {
    const { id } = req.params;
    const inscripciones = await InscripcionVerano.find({ idCursoVerano: id }).lean();
    res.json(inscripciones);
  } catch (error) {
    console.error("❌ GET /cursosVerano/:id/inscripciones:", error);
    res.status(500).json({ error: error.message });
  }
});

router.post("/:id/inscripciones", async (req, res) => {
  try {
    const { id } = req.params;
    const { idAlumno, nombreAlumno, montoPago, semanasPagadas, fechaInicio, fechaFin, fechaPago, notas } = req.body;

    if (!idAlumno || !nombreAlumno || !montoPago || !semanasPagadas || !fechaInicio || !fechaFin) {
      return res.status(400).json({ error: "Faltan campos obligatorios" });
    }

    const curso = await CursoVerano.findOne({ idCursoVerano: id });
    if (!curso) {
      return res.status(404).json({ error: "Curso no encontrado" });
    }

    const fechaInicioObj = parseFechaCalendario(fechaInicio);
    const fechaFinObj = parseFechaCalendario(fechaFin);
    if (!fechaInicioObj || !fechaFinObj || fechaFinObj < fechaInicioObj) {
      return res.status(400).json({ error: "Rango de fechas inválido" });
    }
    const fechaPagoObj = parseFechaCalendario(fechaPago);
    if (!fechaPagoObj) return res.status(400).json({ error: "La fecha de cobro es obligatoria y debe ser válida" });
    const nuevaInscripcion = new InscripcionVerano({
      idCursoVerano: id,
      idAlumno,
      nombreAlumno: nombreAlumno.trim(),
      montoPago: parseFloat(montoPago),
      fechaPago: fechaPagoObj,
      semanasPagadas: parseInt(semanasPagadas),
      fechaInicio: fechaInicioObj,
      fechaFin: fechaFinObj,
      notas: notas || ""
    });

    await nuevaInscripcion.save();
    res.status(201).json(nuevaInscripcion);
  } catch (error) {
    console.error("❌ POST /cursosVerano/:id/inscripciones:", error);
    res.status(500).json({ error: error.message });
  }
});

router.put("/inscripciones/:inscripcionId", async (req, res) => {
  try {
    const { inscripcionId } = req.params;
    const { nombreAlumno, montoPago, semanasPagadas, fechaInicio, fechaFin, fechaPago, notas } = req.body;

    const inscripcion = await InscripcionVerano.findById(inscripcionId);
    if (!inscripcion) {
      return res.status(404).json({ error: "Inscripción no encontrada" });
    }

    if (nombreAlumno !== undefined) inscripcion.nombreAlumno = nombreAlumno.trim();
    if (montoPago !== undefined) inscripcion.montoPago = parseFloat(montoPago);
    if (semanasPagadas !== undefined) inscripcion.semanasPagadas = parseInt(semanasPagadas);
    if (fechaPago !== undefined) {
      const parsed = parseFechaCalendario(fechaPago);
      if (!parsed) return res.status(400).json({ error: "Fecha de cobro inválida" });
      inscripcion.fechaPago = parsed;
    }
    if (fechaInicio) {
      const parsed = parseFechaCalendario(fechaInicio);
      if (!parsed) return res.status(400).json({ error: "Fecha de inicio inválida" });
      inscripcion.fechaInicio = parsed;
    }
    if (fechaFin) {
      const parsed = parseFechaCalendario(fechaFin);
      if (!parsed) return res.status(400).json({ error: "Fecha de fin inválida" });
      inscripcion.fechaFin = parsed;
    }
    if (inscripcion.fechaFin < inscripcion.fechaInicio) {
      return res.status(400).json({ error: "Rango de fechas inválido" });
    }
    if (notas !== undefined) inscripcion.notas = notas;

    await inscripcion.save();
    res.json({ ok: true, mensaje: "Inscripción actualizada", inscripcion });
  } catch (error) {
    console.error("❌ PUT /cursosVerano/inscripciones/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

router.delete("/inscripciones/:inscripcionId", async (req, res) => {
  try {
    const { inscripcionId } = req.params;
    const inscripcion = await InscripcionVerano.findByIdAndDelete(inscripcionId);
    if (!inscripcion) {
      return res.status(404).json({ error: "Inscripción no encontrada" });
    }
    res.json({ ok: true, mensaje: "Inscripción eliminada" });
  } catch (error) {
    console.error("❌ DELETE /cursosVerano/inscripciones/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// RENTABILIDAD
// ============================================================

router.get("/:id/rentabilidad", async (req, res) => {
  try {
    const { id } = req.params;
    
    const curso = await CursoVerano.findOne({ idCursoVerano: id });
    if (!curso) {
      return res.status(404).json({ error: "Curso no encontrado" });
    }

    const profesores = await Profesor.find().lean();
    const profesoresMap = new Map();
    profesores.forEach(p => {
      profesoresMap.set(p.idProfesor, p.nombre || p.idProfesor);
    });

    const asignaciones = await AsignacionProfesorVerano.find({ idCursoVerano: id });
    const inscripciones = await InscripcionVerano.find({ idCursoVerano: id });

    // Esta vista es operativa: la nómina real se registra exclusivamente en Pago Profesores.
    // No estimamos costos a partir de la asignación para evitar presentarlos como egresos contables.
    const ingresos = inscripciones.reduce((sum, ins) => sum + (ins.montoPago || 0), 0);
    const resumenAsignaciones = asignaciones.map(asig => {
      const dias = Array.isArray(asig.dias) ? asig.dias : [];
      return {
        profesor: asig.nombreProfesor || profesoresMap.get(asig.idProfesor) || asig.idProfesor || 'Sin nombre',
        dias,
        horasPorDia: asig.horasPorDia,
        semanas: asig.semanas,
        horasProgramadas: dias.length * (asig.horasPorDia || 0) * (asig.semanas || 1),
      };
    });

    res.json({
      idCursoVerano: id,
      nombre: curso.nombre,
      ingresos,
      costos: null,
      utilidad: null,
      alumnosInscritos: inscripciones.length,
      profesoresAsignados: asignaciones.length,
      detalle: {
        inscripciones: inscripciones.map(ins => ({
          id: ins._id,
          alumno: ins.nombreAlumno || ins.idAlumno || 'Sin nombre',
          monto: ins.montoPago,
          semanas: ins.semanasPagadas,
          fechaInicio: ins.fechaInicio,
          fechaFin: ins.fechaFin
        })),
        asignaciones: resumenAsignaciones
      }
    });
  } catch (error) {
    console.error("❌ GET /cursosVerano/:id/rentabilidad:", error);
    res.status(500).json({ error: error.message });
  }
});
export default router;