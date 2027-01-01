/**
 * Totales globales de cobranza para el mes/año seleccionados.
 * Recibe todos los registros filtrados, no una página de resultados.
 */
export function calcularTotalesCobranza(pagos, mes, anio) {
  return (Array.isArray(pagos) ? pagos : []).reduce(
    (totales, pago) => {
      if (pago?.activo === false) return totales;
      const periodo = (pago?.periodosMensuales || []).find((item) => {
        if (!item?.vencimiento) return false;
        const fecha = new Date(item.vencimiento);
        return !Number.isNaN(fecha.getTime()) &&
          fecha.getUTCMonth() === Number(mes) - 1 &&
          fecha.getUTCFullYear() === Number(anio);
      });
      if (!periodo) return totales;
      totales.totalPorRecolectar += Number(periodo.saldo) || 0;
      totales.totalRecolectado += Number(periodo.pagado) || 0;
      return totales;
    },
    { totalPorRecolectar: 0, totalRecolectado: 0 }
  );
}
