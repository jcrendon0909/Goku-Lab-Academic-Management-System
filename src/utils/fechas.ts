// src/utils/fechas.ts

/**
 * Extrae el string "YYYY-MM-DD" de cualquier fecha ISO o Date.
 */
export function extraerFechaString(fechaRaw: string | Date | undefined | null): string {
  if (!fechaRaw) return "";
  if (fechaRaw instanceof Date) {
    if (Number.isNaN(fechaRaw.getTime())) return "";
    return fechaRaw.toISOString().slice(0, 10);
  }
  const str = String(fechaRaw);
  if (str.includes('T')) return str.split('T')[0];
  return str;
}

/**
 * Formatea la fecha visualmente SIN usar objetos Date.
 * Retorna algo como "10 may 2024".
 */
export function formatearFechaDisplay(fechaRaw: string | Date | undefined | null): string {
  const fechaStr = extraerFechaString(fechaRaw);
  if (!fechaStr) return "";
  
  const partes = fechaStr.split('-');
  if (partes.length !== 3) return fechaStr;
  
  const [year, month, day] = partes;
  const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const mesNombre = meses[parseInt(month) - 1] || month;
  
  return `${day} ${mesNombre} ${year}`;
}

/**
 * Convierte una fecha civil a un Date UTC al mediodía para cálculos internos.
 * Así conserva el día calendario aunque el navegador use otra zona horaria.
 */
export function parsearFechaLocal(fechaRaw: string | Date | undefined | null): Date {
  const fechaStr = extraerFechaString(fechaRaw);
  if (!fechaStr) return new Date(`${fechaHoyMexico()}T12:00:00.000Z`);
  return new Date(`${fechaStr}T12:00:00.000Z`);
}

/** Fecha de hoy en el calendario operativo de GōkuLab (Ciudad de México). */
export function fechaHoyMexico(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}


/** Devuelve el día civil de un instante en la zona operativa de GōkuLab. */
export function fechaCalendarioDesdeInstant(valor: string | Date | null | undefined): string {
  if (!valor) return "";
  const raw = valor instanceof Date ? valor.toISOString() : String(valor);
  const dateOnly = raw.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (dateOnly) return dateOnly[1];
  // Las fechas civiles persistidas por el backend usan medianoche UTC.
  // No convertirlas a la zona horaria local porque desplazaría el día al anterior.
  const medianocheUtc = raw.match(/^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.000)?Z$/);
  if (medianocheUtc) return medianocheUtc[1];
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(valor instanceof Date ? valor : new Date(valor));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

/** Hora de un instante en Ciudad de México (HH:mm). */
export function horaMexicoDesdeInstant(valor: string | Date | null | undefined): string {
  if (!valor) return "";
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(valor instanceof Date ? valor : new Date(valor));
}

/** Día de la semana de un instante en Ciudad de México. */
export function diaSemanaMexicoDesdeInstant(valor: string | Date | null | undefined): string {
  if (!valor) return "";
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City",
    weekday: "long",
  }).format(valor instanceof Date ? valor : new Date(valor));
}

/** Presentación de fecha y hora en la zona operativa de GōkuLab. */
export function formatearFechaHoraMexico(valor: string | Date | null | undefined): string {
  if (!valor) return "";
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City",
    dateStyle: "short",
    timeStyle: "short",
  }).format(valor instanceof Date ? valor : new Date(valor));
}
