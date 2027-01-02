/**
 * Totales globales de cobranza para el mes/año seleccionados.
 * El adeudo se atribuye al mes de vencimiento; el ingreso, a la fecha real
 * en que se recibió cada movimiento, sin duplicar abonos aplicados a varios meses.
 */
export function calcularTotalesCobranza(pagos, mes, anio) {
  return (Array.isArray(pagos) ? pagos : []).reduce(
    (totales, pago) => {
      if (pago?.activo === false) return totales;

      const periodos = Array.isArray(pago?.periodosMensuales)
        ? pago.periodosMensuales
        : [];
      const periodoDelMes = periodos.find((item) => {
        if (!item?.vencimiento) return false;
        const fecha = new Date(item.vencimiento);
        return !Number.isNaN(fecha.getTime()) &&
          fecha.getUTCMonth() === Number(mes) - 1 &&
          fecha.getUTCFullYear() === Number(anio);
      });
      if (periodoDelMes) {
        totales.totalPorRecolectar += Number(periodoDelMes.saldo) || 0;
      }

      const movimientos = Array.isArray(pago?.movimientosAbono)
        ? pago.movimientosAbono
        : [];
      const idsMovimientos = new Set();
      for (const movimiento of movimientos) {
        if (!movimiento?.fechaAbono) continue;
        const fecha = new Date(movimiento.fechaAbono);
        if (Number.isNaN(fecha.getTime()) ||
            fecha.getUTCMonth() !== Number(mes) - 1 ||
            fecha.getUTCFullYear() !== Number(anio)) continue;
        const id = movimiento.abonoId || `${fecha.getTime()}-${movimiento.montoAbono}`;
        if (idsMovimientos.has(id)) continue;
        idsMovimientos.add(id);
        totales.totalRecolectado += Number(movimiento.montoAbono) || 0;
      }

      // Compatibilidad con cargos históricos pagados sin documento Abono.
      for (const periodo of periodos) {
        if (periodo.tieneAbonosRegistrados === true ||
            (Array.isArray(periodo.abonosAplicados) && periodo.abonosAplicados.length)) continue;
        if (periodo.status !== "Pagado" || !periodo.fechaPagoReal) continue;
        const fecha = new Date(periodo.fechaPagoReal);
        if (!Number.isNaN(fecha.getTime()) &&
            fecha.getUTCMonth() === Number(mes) - 1 &&
            fecha.getUTCFullYear() === Number(anio)) {
          totales.totalRecolectado += Number(periodo.pagado) || 0;
        }
      }
      return totales;
    },
    { totalPorRecolectar: 0, totalRecolectado: 0 }
  );
}
