import express from "express";
import Pago from "../models/Pago.js";
import Alumno from "../models/Alumno.js";
import Gasto from "../models/Gasto.js";
import { fechaHoyCalendarioMexico, parseFechaCalendario, rangoMesCalendario } from "../utils/fechasCalendario.js";
import { mesAnioDesdeFecha, MESES_LABEL } from "../utils/periodos.js";

const router = express.Router();

const normalizarMesNumero = (valor) => {
    if (!valor) return null;
    const numerico = Number(valor);
    if (Number.isInteger(numerico) && numerico >= 1 && numerico <= 12) return numerico;
    const indice = MESES_LABEL.findIndex((mes) => mes.toLowerCase() === String(valor).trim().toLowerCase());
    return indice >= 0 ? indice + 1 : null;
};

// --- 1. Resumen General: Ingresos, Gastos, Utilidad ---
router.get("/resumen", async (req, res) => {
    try {
        const { anio = Number(fechaHoyCalendarioMexico().slice(0, 4)), mes } = req.query;

        // Gastos se filtran por la fecha civil persistida, no por campos legacy derivados.
        const anioNum = Number(anio);
        const mesNumero = normalizarMesNumero(mes);
        const rangoGastos = mesNumero
            ? rangoMesCalendario(anioNum, mesNumero)
            : {
                inicio: new Date(Date.UTC(anioNum, 0, 1)),
                fin: new Date(Date.UTC(anioNum + 1, 0, 1)),
              };
        const filtroAnio = { anio: parseInt(anio) };
        if (mes) filtroAnio.mes = mes;

        // Total de Ingresos (suma de montos de pago de alumnos activos o estables)
        // Aquí puedes filtrar por situación_percibida si quieres (ej: solo "Estable" y "Terminó curso")
        const ingresos = await Pago.aggregate([
            { $match: { ...filtroAnio, activo: true } },
            { $group: { _id: null, total: { $sum: "$montoPago" } } }
        ]);

        // Total de Gastos
        const gastos = await Gasto.aggregate([
            { $match: { fecha: { $gte: rangoGastos.inicio, $lt: rangoGastos.fin }, activo: { $ne: false } } },
            { $group: { _id: null, total: { $sum: "$monto" } } }
        ]);

        const totalIngresos = ingresos.length > 0 ? ingresos[0].total : 0;
        const totalGastos = gastos.length > 0 ? gastos[0].total : 0;
        const utilidad = totalIngresos - totalGastos;
        const porcentajeUtilidad = totalIngresos > 0 ? (utilidad / totalIngresos) * 100 : 0;

        res.json({
            anio: parseInt(anio),
            mes: mes || "Anual",
            ingresos: totalIngresos,
            gastos: totalGastos,
            utilidad,
            porcentajeUtilidad: parseFloat(porcentajeUtilidad.toFixed(2))
        });
    } catch (error) {
        console.error("ERROR RESUMEN FINANCIERO:", error);
        res.status(500).json({ error: "Error al obtener resumen financiero", detalle: error.message });
    }
});

// --- 2. Rentabilidad por Profesor ---
router.get("/rentabilidad-profesores", async (req, res) => {
    try {
        const { anio = Number(fechaHoyCalendarioMexico().slice(0, 4)), mes } = req.query;

        // Filtro de año para pagos
        const filtroAnio = { anio: parseInt(anio) };
        if (mes) filtroAnio.mes = mes;

        // 1. Ingresos por profesor: sumar montos de pago agrupados por profesor
        // Nota: Asumimos que el profesor se obtiene del curso en Inscripcion o del pago.
        // Para este ejemplo, usaremos un campo `profesor` en Pago (si no existe, podemos obtenerlo de Inscripcion).
        // Como no tenemos ese campo en Pago, haremos un lookup con Inscripcion.
        const ingresosPorProfesor = await Pago.aggregate([
            { $match: { ...filtroAnio, activo: true } },
            {
                $lookup: {
                    from: "inscripciones",
                    localField: "idAlumno",
                    foreignField: "idAlumno",
                    as: "inscripcion"
                }
            },
            { $unwind: { path: "$inscripcion", preserveNullAndEmptyArrays: true } },
            {
                $group: {
                    _id: "$inscripcion.profesor", // Asumiendo que Inscripcion tiene campo `profesor`
                    totalIngresos: { $sum: "$montoPago" },
                    alumnos: { $addToSet: "$idAlumno" }
                }
            },
            {
                $project: {
                    profesor: { $ifNull: ["$_id", "Sin Profesor"] },
                    totalIngresos: 1,
                    numAlumnos: { $size: "$alumnos" },
                    _id: 0
                }
            }
        ]);

        // 2. Costo por profesor (lo obtienes de una tabla de configuración o de un modelo Profesor)
        // Aquí puedes mockearlo o consultar un modelo Profesor si existe.
        // Por ahora, usaremos un objeto en memoria para simular.
        const costoPorProfesor = {
            "Ana Karina Matías": 13000,
            "Eduardo Castro": 6400,
            "José Daniel Piña": 0,
            "Adam": 0,
            "Claudia Sierra": 0,
            "Juan Carlos Rendón": 0,
            "Krishna": 1200,
            "Robotica": 2400,
            "Daniel Altamirano": 3200,
            "Lizbeth": 2400
        };

        // 3. Combinar y calcular utilidad
        const resultado = ingresosPorProfesor.map(item => {
            const costo = costoPorProfesor[item.profesor] || 0;
            const utilidad = item.totalIngresos - costo;
            const porcentajeUtilidad = item.totalIngresos > 0 ? (utilidad / item.totalIngresos) * 100 : 0;

            return {
                profesor: item.profesor,
                alumnos: item.numAlumnos,
                ingresos: item.totalIngresos,
                costo,
                utilidad,
                porcentajeUtilidad: parseFloat(porcentajeUtilidad.toFixed(2))
            };
        });

        res.json(resultado);
    } catch (error) {
        console.error("ERROR RENTABILIDAD PROFESORES:", error);
        res.status(500).json({ error: "Error al obtener rentabilidad por profesor", detalle: error.message });
    }
});

// --- 3. (Opcional) Ingresos por Curso y Mes ---
router.get("/ingresos-por-curso", async (req, res) => {
    try {
        const { anio = Number(fechaHoyCalendarioMexico().slice(0, 4)) } = req.query;

        const ingresosPorCurso = await Pago.aggregate([
            { $match: { anio: parseInt(anio), activo: true } },
            {
                $group: {
                    _id: { mes: "$mesCorrespondiente", curso: "$nombreCurso" },
                    total: { $sum: "$montoPago" }
                }
            },
            {
                $group: {
                    _id: "$_id.mes",
                    cursos: { $push: { nombre: "$_id.curso", total: "$total" } },
                    totalMes: { $sum: "$total" }
                }
            },
            { $sort: { "_id": 1 } } // Ordenar por mes
        ]);

        res.json(ingresosPorCurso);
    } catch (error) {
        console.error("ERROR INGRESOS POR CURSO:", error);
        res.status(500).json({ error: "Error al obtener ingresos por curso", detalle: error.message });
    }
});

// --- 4. (Opcional) Lista de Gastos con Filtros ---
router.get("/gastos", async (req, res) => {
    try {
        const { mes, anio, categoria } = req.query;
        const filtro = { activo: { $ne: false } };
        if (mes && anio && normalizarMesNumero(mes)) {
            const rango = rangoMesCalendario(Number(anio), normalizarMesNumero(mes));
            filtro.fecha = { $gte: rango.inicio, $lt: rango.fin };
        } else if (anio) {
            filtro.fecha = {
                $gte: new Date(Date.UTC(Number(anio), 0, 1)),
                $lt: new Date(Date.UTC(Number(anio) + 1, 0, 1)),
            };
        } else if (mes) {
            filtro.mes = mes;
        }
        if (categoria) filtro.categoria = categoria;

        const gastos = await Gasto.find(filtro).sort({ fecha: -1 });
        res.json(gastos);
    } catch (error) {
        console.error("ERROR LISTA GASTOS:", error);
        res.status(500).json({ error: "Error al obtener gastos", detalle: error.message });
    }
});

// --- 5. (Opcional) Crear un Gasto ---
router.post("/gastos", async (req, res) => {
    try {
        const fecha = parseFechaCalendario(req.body.fecha || fechaHoyCalendarioMexico());
        if (!fecha) return res.status(400).json({ error: "Fecha de gasto inválida" });
        const derivado = mesAnioDesdeFecha(fecha);
        const nuevoGasto = new Gasto({ ...req.body, fecha, mes: derivado.mes, anio: derivado.anio });
        await nuevoGasto.save();
        res.status(201).json(nuevoGasto);
    } catch (error) {
        console.error("ERROR CREAR GASTO:", error);
        res.status(400).json({ error: "Error al crear gasto", detalle: error.message });
    }
});

export default router;