import express from 'express';
import { requireRole } from '../middleware/auth.js';
import PagoProfesor from '../models/PagoProfesor.js';
import Profesor from '../models/Profesor.js';
import { parseFechaCalendario as parseDiaCalendario, fechaHoyCalendarioMexico } from '../utils/fechasCalendario.js';

const router = express.Router();

// Datos financieros y operaciones administrativas: acceso exclusivo de administradores.
router.use(requireRole("admin"));

// ============================================================
// HELPERS DE FECHA (evitan corrimiento de timezone)
// ============================================================

/** Los pagos a profesores son fechas civiles; no dependen del huso del servidor. */
function parseFechaCalendario(fechaInput) {
  return parseDiaCalendario(fechaInput || fechaHoyCalendarioMexico());
}

/**
 * Devuelve { inicio, fin } del día en UTC a partir de "YYYY-MM-DD".
 * Se usa para filtros: incluye TODO el día, no solo desde medianoche UTC.
 */
function rangoDiaUTC(fechaInput) {
  const fechaStr = String(fechaInput).split('T')[0];
  return {
    inicio: new Date(fechaStr + 'T00:00:00.000Z'),
    fin: new Date(fechaStr + 'T23:59:59.999Z'),
  };
}

// GET / - Obtener todos los pagos (con filtros opcionales)
router.get('/', async (req, res) => {
  try {
    const { idProfesor, desde, hasta } = req.query;
    const filtro = {};
    if (idProfesor) filtro.idProfesor = idProfesor;
    if (desde || hasta) {
      filtro.fecha = {};
      if (desde) filtro.fecha.$gte = rangoDiaUTC(desde).inicio;
      if (hasta) filtro.fecha.$lte = rangoDiaUTC(hasta).fin;
    }
    const pagos = await PagoProfesor.find(filtro).sort({ fecha: -1 }).lean();
    res.json(pagos);
  } catch (error) {
    console.error('❌ GET /pagos-profesores:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST / - Crear un pago (con cálculo automático)
router.post('/', async (req, res) => {
  try {
    const { idProfesor, fecha, horasTrabajadas, metodoPago, observaciones } = req.body;

    const horas = Number(horasTrabajadas ?? 0);
    if (!Number.isFinite(horas) || horas < 0) {
      return res.status(400).json({ error: 'Las horas/semanas registradas deben ser un número válido y no negativo.' });
    }
    const fechaPago = parseFechaCalendario(fecha || fechaHoyCalendarioMexico());
    if (!fechaPago || Number.isNaN(fechaPago.getTime())) {
      return res.status(400).json({ error: 'La fecha del pago no es válida.' });
    }

    const profesor = await Profesor.findOne({ idProfesor }).lean();
    if (!profesor) {
      return res.status(404).json({ error: 'Profesor no encontrado' });
    }

    const tipoPago = profesor.tipoPago || 'fijo_mensual';
    let montoCalculado = 0;

    if (tipoPago === 'por_hora') {
      const salarioPorHora = Number(profesor.salarioPorHora) || 0;
      montoCalculado = horas * salarioPorHora;
    } else {
      const salarioMensual = Number(profesor.salarioMensual) || 0;
      const semanas = horas || 1;
      montoCalculado = (salarioMensual / 4) * semanas;
    }
    if (!Number.isFinite(montoCalculado) || montoCalculado < 0) {
      return res.status(400).json({ error: 'No se pudo calcular un monto de pago válido.' });
    }

    const nuevoPago = new PagoProfesor({
      idProfesor,
      nombreProfesor: profesor.nombre,
      tipoPago,
      salarioPorHora: profesor.salarioPorHora || 0,
      salarioMensual: profesor.salarioMensual || 0,
      fecha: fechaPago,
      horasTrabajadas: horas,
      montoCalculado,
      metodoPago: metodoPago || 'Efectivo',
      observaciones: observaciones || '',
      creadoPor: req.user?.usuario || 'admin',
    });

    await nuevoPago.save();
    res.status(201).json(nuevoPago);
  } catch (error) {
    console.error('❌ POST /pagos-profesores:', error);
    res.status(500).json({ error: error.message });
  }
});

// PATCH /:id - Editar pago (recalcula si cambian horas o datos)
router.patch('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { fecha, horasTrabajadas, metodoPago, observaciones } = req.body;

    const pago = await PagoProfesor.findById(id);
    if (!pago) {
      return res.status(404).json({ error: 'Pago no encontrado' });
    }

    let montoCalculado = pago.montoCalculado;
    if (horasTrabajadas !== undefined) {
      const horas = Number(horasTrabajadas);
      if (!Number.isFinite(horas) || horas < 0) {
        return res.status(400).json({ error: 'Las horas/semanas registradas deben ser un número válido y no negativo.' });
      }
      if (pago.tipoPago === 'por_hora') {
        montoCalculado = horas * (pago.salarioPorHora || 0);
      } else {
        const semanas = horas || 1;
        montoCalculado = (pago.salarioMensual / 4) * semanas;
      }
      if (!Number.isFinite(montoCalculado) || montoCalculado < 0) {
        return res.status(400).json({ error: 'No se pudo calcular un monto de pago válido.' });
      }
      pago.horasTrabajadas = horas;
    }

    if (fecha !== undefined) {
      const fechaPago = parseFechaCalendario(fecha);
      if (!fechaPago || Number.isNaN(fechaPago.getTime())) {
        return res.status(400).json({ error: 'La fecha del pago no es válida.' });
      }
      pago.fecha = fechaPago;
    }
    pago.montoCalculado = montoCalculado;
    if (metodoPago) pago.metodoPago = metodoPago;
    if (observaciones !== undefined) pago.observaciones = observaciones;
    pago.updatedAt = new Date();

    await pago.save();
    res.json(pago);
  } catch (error) {
    console.error('❌ PATCH /pagos-profesores/:id:', error);
    res.status(500).json({ error: error.message });
  }
});

// DELETE /:id - Eliminar pago (soft delete)
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const pago = await PagoProfesor.findByIdAndUpdate(
      id,
      { activo: false, updatedAt: new Date() },
      { new: true }
    );
    if (!pago) {
      return res.status(404).json({ error: 'Pago no encontrado' });
    }
    res.json({ ok: true, mensaje: 'Pago eliminado' });
  } catch (error) {
    console.error('❌ DELETE /pagos-profesores/:id:', error);
    res.status(500).json({ error: error.message });
  }
});

export default router;