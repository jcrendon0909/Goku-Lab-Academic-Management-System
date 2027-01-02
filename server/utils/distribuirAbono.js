/**
 * Distribuye un único cobro, en orden cronológico, entre cargos mensuales.
 * El cobro conserva su fecha e importe total; cada aplicación solo representa
 * cuánto de ese movimiento cubre un periodo. Los importes se manejan en centavos.
 */
const aCentavos = (valor) => Math.round((Number(valor) + Number.EPSILON) * 100);

/** Calcula el cargo neto de un periodo después de aplicar su descuento porcentual. */
export function calcularImporteNetoPeriodo(montoMensual, descuentoPorcentaje = 0) {
  const montoCentavos = aCentavos(montoMensual);
  const descuento = Number(descuentoPorcentaje);
  if (!Number.isFinite(montoCentavos) || montoCentavos < 0 ||
      !Number.isFinite(descuento) || descuento < 0 || descuento > 100) {
    throw new Error("El importe o porcentaje de descuento del periodo no es válido.");
  }
  return Math.round(montoCentavos * (1 - descuento / 100)) / 100;
}

/** Genera vencimientos mensuales civiles, incluyendo meses más allá del horizonte ordinario. */
export function generarVencimientosMensuales({
  fechaInicioPago,
  diaPago,
  fechaFin = null,
  maxPeriodos = 120,
}) {
  const inicio = fechaInicioPago instanceof Date ? fechaInicioPago : new Date(fechaInicioPago);
  const fin = fechaFin
    ? (fechaFin instanceof Date ? fechaFin : new Date(fechaFin))
    : null;
  const dia = Number(diaPago);
  const limite = Math.min(120, Math.max(0, Math.floor(Number(maxPeriodos) || 0)));
  if (Number.isNaN(inicio.getTime()) || (fin && Number.isNaN(fin.getTime())) ||
      !Number.isInteger(dia) || dia < 1 || dia > 31) {
    throw new Error("Los datos para generar vencimientos mensuales no son válidos.");
  }
  const vencimientos = [];
  for (let offset = 0; offset < limite; offset += 1) {
    const indiceMes = inicio.getUTCFullYear() * 12 + inicio.getUTCMonth() + offset;
    const anio = Math.floor(indiceMes / 12);
    const mes = indiceMes % 12;
    const ultimoDia = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
    const vencimiento = new Date(Date.UTC(anio, mes, Math.min(dia, ultimoDia)));
    if (fin && vencimiento > fin) break;
    vencimientos.push(vencimiento);
  }
  return vencimientos;
}

export function distribuirAbonoEntrePeriodos({ montoAbono, periodos = [] }) {
  const totalCentavos = aCentavos(montoAbono);
  if (!Number.isFinite(totalCentavos) || totalCentavos < 0) {
    throw new Error("El monto del abono debe ser un número válido no negativo.");
  }

  const ordenados = [...periodos].sort((a, b) => {
    const fechaA = new Date(a.fechaInicioPago).getTime();
    const fechaB = new Date(b.fechaInicioPago).getTime();
    return fechaA - fechaB || String(a.pagoId).localeCompare(String(b.pagoId));
  });

  let restante = totalCentavos;
  const aplicaciones = [];

  for (const periodo of ordenados) {
    if (restante <= 0) break;
    if (!periodo?.pagoId) continue;

    const pendiente = aCentavos(periodo.montoPendiente);
    if (!Number.isFinite(pendiente) || pendiente <= 0) continue;

    const aplicado = Math.min(restante, pendiente);
    aplicaciones.push({
      pagoId: String(periodo.pagoId),
      montoAplicado: aplicado / 100,
      ...(Number(periodo.descuentoPorcentaje) > 0
        ? { descuentoPorcentaje: Math.min(100, Math.max(0, Number(periodo.descuentoPorcentaje))) }
        : {}),
    });
    restante -= aplicado;
  }

  return {
    aplicaciones,
    montoAplicado: (totalCentavos - restante) / 100,
    saldoNoAplicado: restante / 100,
  };
}
