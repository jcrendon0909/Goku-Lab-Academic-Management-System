import { parseFechaCalendario, parseFechaHoraMexico, horaMexico, diaSemanaMexico } from "./fechasCalendario.js";

/**
 * Parseador de fechas del sistema:
 * - YYYY-MM-DD: fecha civil, guardada a medianoche UTC.
 * - Fecha/hora sin offset: hora civil de Ciudad de México, convertida a UTC.
 * - ISO con Z u offset: instante absoluto conservado.
 */

/**
 * Parsea múltiples formatos de fecha a Date object
 * Soporta:
 * - ISO 8601: "2024-05-15T14:30:00Z" o "2024-05-15T14:30:00"
 * - SQL: "2024-05-15 14:30:00"
 * - Input date: "2024-05-15"
 * - JavaScript Date string (fallback)
 */
export function parseFechaFlexible(valor) {
  if (!valor) return null;
  const str = String(valor).trim();
  if (!str) return null;

  const mes = str.match(/^(\\d{4})-(\\d{2})$/);
  if (mes) return parseFechaCalendario(`${mes[1]}-${mes[2]}-01`);

  const soloDia = str.match(/^\\d{4}-\\d{2}-\\d{2}$/);
  if (soloDia) return parseFechaCalendario(str);

  // Los ISO con zona horaria explícita representan instantes absolutos.
  if (/(Z|[+-]\\d{2}:?\\d{2})$/i.test(str)) {
    const fecha = new Date(str);
    return Number.isNaN(fecha.getTime()) ? null : fecha;
  }

  // Los datetime sin offset son horas civiles de Ciudad de México.
  if (/^\\d{4}-\\d{2}-\\d{2}[ T]\\d{2}:\\d{2}/.test(str)) {
    return parseFechaHoraMexico(str);
  }

  // Fallback para formatos JavaScript Date string u otros ISO reconocibles.
  const fecha = new Date(str);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

/**
 * Valida que una fecha es válida
 * Usado después de parsear para confirmar
 */
export function esFechaValida(fecha) {
  if (!fecha) return false;
  const d = fecha instanceof Date ? fecha : new Date(fecha);
  return !isNaN(d.getTime());
}

/**
 * Convierte Date a ISO 8601 string para enviar al frontend
 * Formato: YYYY-MM-DDTHH:mm:00Z
 */
export function fechaAISO(fecha) {
  if (!fecha) return "";
  const d = fecha instanceof Date ? fecha : new Date(fecha);
  if (isNaN(d.getTime())) return "";
  return d.toISOString();
}

/**
 * Extrae solo la fecha (YYYY-MM-DD) sin hora
 */
export function extraerFecha(fecha) {
  if (!fecha) return "";
  const d = fecha instanceof Date ? fecha : new Date(fecha);
  if (isNaN(d.getTime())) return "";
  return d.toISOString().split("T")[0];
}

/**
 * Extrae solo la hora (HH:mm) de una fecha
 */
export function extraerHora(fecha) {
  if (!fecha) return "";
  const d = fecha instanceof Date ? fecha : new Date(fecha);
  if (isNaN(d.getTime())) return "";
  
  return horaMexico(d);
}

/**
 * Extrae el día de la semana en español
 */
export function extraerDia(fecha) {
  if (!fecha) return "";
  const d = fecha instanceof Date ? fecha : new Date(fecha);
  if (isNaN(d.getTime())) return "";
  
  const texto = String(fecha).trim();
  if (/^\\d{4}-\\d{2}-\\d{2}$/.test(texto)) {
    const calendario = parseFechaCalendario(texto);
    const dias = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
    return dias[calendario.getUTCDay()];
  }
  return diaSemanaMexico(d);
}
