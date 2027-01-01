/**
 * Fechas de calendario: representan un día civil, no un instante horario.
 * Convención persistida: medianoche UTC. No usar getters/setters locales.
 */
export function parseFechaCalendario(valor) {
  if (valor instanceof Date) {
    if (Number.isNaN(valor.getTime())) return null;
    return new Date(Date.UTC(valor.getUTCFullYear(), valor.getUTCMonth(), valor.getUTCDate()));
  }

  const texto = String(valor ?? "").trim();
  const match = texto.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/);
  if (match) {
    const anio = Number(match[1]);
    const mes = Number(match[2]);
    const dia = Number(match[3]);
    const fecha = new Date(Date.UTC(anio, mes - 1, dia));
    if (
      fecha.getUTCFullYear() !== anio ||
      fecha.getUTCMonth() !== mes - 1 ||
      fecha.getUTCDate() !== dia
    ) return null;
    return fecha;
  }

  const fecha = new Date(texto);
  if (Number.isNaN(fecha.getTime())) return null;
  return new Date(Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth(), fecha.getUTCDate()));
}

/** Ajusta el día de vencimiento conservando año y mes; recorta al último día del mes. */
export function fechaCalendarioConDia(valor, dia) {
  const fecha = parseFechaCalendario(valor);
  const diaNumero = Number(dia);
  if (!fecha || !Number.isInteger(diaNumero) || diaNumero < 1 || diaNumero > 31) return null;
  const anio = fecha.getUTCFullYear();
  const mes = fecha.getUTCMonth();
  const ultimoDia = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(anio, mes, Math.min(diaNumero, ultimoDia)));
}

/** Rango mensual [inicio, fin) para fechas civiles almacenadas en UTC. */
export function rangoMesCalendario(anio, mes) {
  return {
    inicio: new Date(Date.UTC(Number(anio), Number(mes) - 1, 1)),
    fin: new Date(Date.UTC(Number(anio), Number(mes), 1)),
  };
}

/** Fecha actual expresada como día calendario de Ciudad de México. */
export function fechaHoyCalendarioMexico() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

/** Rango [inicio, fin) del día civil UTC correspondiente. */
export function rangoDiaCalendario(fecha) {
  const dia = parseFechaCalendario(fecha);
  if (!dia) throw new Error("Fecha inválida");
  return {
    inicio: dia,
    fin: new Date(Date.UTC(dia.getUTCFullYear(), dia.getUTCMonth(), dia.getUTCDate() + 1)),
  };
}

const ZONA_MEXICO = "America/Mexico_City";

function partesEnMexico(valor) {
  const fecha = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(fecha.getTime())) return null;
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONA_MEXICO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "long",
    hourCycle: "h23",
  }).formatToParts(fecha);
  return Object.fromEntries(partes.map((p) => [p.type, p.value]));
}

/** Convierte una hora civil de CDMX a un instante UTC sin usar TZ del servidor. */
function mexicoLocalAUTC(anio, mes, dia, hora = 0, minuto = 0, segundo = 0) {
  const objetivo = Date.UTC(anio, mes - 1, dia, hora, minuto, segundo);
  let candidato = objetivo;
  for (let i = 0; i < 4; i++) {
    const p = partesEnMexico(new Date(candidato));
    if (!p) break;
    const representado = Date.UTC(
      Number(p.year), Number(p.month) - 1, Number(p.day),
      Number(p.hour), Number(p.minute), Number(p.second)
    );
    const diferencia = objetivo - representado;
    candidato += diferencia;
    if (diferencia === 0) break;
  }
  return new Date(candidato);
}

function esFechaCivilHoraValida(anio, mes, dia, hora, minuto, segundo = 0) {
  const ultimoDia = mes >= 1 && mes <= 12
    ? new Date(Date.UTC(anio, mes, 0)).getUTCDate()
    : 0;
  return Number.isInteger(anio) && Number.isInteger(mes) && Number.isInteger(dia) &&
    Number.isInteger(hora) && Number.isInteger(minuto) && Number.isInteger(segundo) &&
    dia >= 1 && dia <= ultimoDia &&
    hora >= 0 && hora <= 23 &&
    minuto >= 0 && minuto <= 59 &&
    segundo >= 0 && segundo <= 59;
}

/** Parsea un datetime-local como hora CDMX; ISO con Z/offset conserva su instante. */
export function parseFechaHoraMexico(valor) {
  if (!valor) return null;
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : new Date(valor);
  const texto = String(valor).trim();
  const tieneOffset = /(Z|[+-]\d{2}:?\d{2})$/i.test(texto);
  if (tieneOffset) {
    const matchISO = texto.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i);
    if (!matchISO || !esFechaCivilHoraValida(
      Number(matchISO[1]), Number(matchISO[2]), Number(matchISO[3]),
      Number(matchISO[4]), Number(matchISO[5]), Number(matchISO[6] || 0)
    )) return null;
    const offset = matchISO[7];
    if (offset.toUpperCase() !== "Z") {
      const offsetDigits = offset.slice(1).replace(":", "");
      if (Number(offsetDigits.slice(0, 2)) > 23 || Number(offsetDigits.slice(2, 4)) > 59) return null;
    }
    const fecha = new Date(texto);
    return Number.isNaN(fecha.getTime()) ? null : fecha;
  }
  const match = texto.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (match) {
    const anio = Number(match[1]);
    const mes = Number(match[2]);
    const dia = Number(match[3]);
    const hora = Number(match[4]);
    const minuto = Number(match[5]);
    const segundo = Number(match[6] || 0);
    if (!esFechaCivilHoraValida(anio, mes, dia, hora, minuto, segundo)) return null;
    return mexicoLocalAUTC(anio, mes, dia, hora, minuto, segundo);
  }
  const fecha = new Date(texto);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

/** YYYY-MM-DD de un instante visto en Ciudad de México. */
export function fechaCalendarioMexico(valor) {
  const texto = typeof valor === "string" ? valor.trim() : "";
  const dateOnly = texto.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (dateOnly) return dateOnly[1];
  const p = partesEnMexico(valor);
  return p ? `${p.year}-${p.month}-${p.day}` : "";
}

export function horaMexico(valor) {
  const p = partesEnMexico(valor);
  return p ? `${p.hour}:${p.minute}` : "";
}

export function diaSemanaMexico(valor) {
  const p = partesEnMexico(valor);
  if (!p) return "";
  const dias = {
    sunday: "domingo", monday: "lunes", tuesday: "martes",
    wednesday: "miércoles", thursday: "jueves", friday: "viernes",
    saturday: "sábado",
  };
  return dias[p.weekday] || "";
}

/** Rango UTC [inicio, fin) que corresponde a un día local de CDMX. */
export function rangoDiaMexico(valor) {
  const p = partesEnMexico(valor);
  if (!p) throw new Error("Fecha/hora inválida");
  const anio = Number(p.year), mes = Number(p.month), dia = Number(p.day);
  const siguiente = new Date(Date.UTC(anio, mes - 1, dia + 1));
  return {
    inicio: mexicoLocalAUTC(anio, mes, dia),
    fin: mexicoLocalAUTC(siguiente.getUTCFullYear(), siguiente.getUTCMonth() + 1, siguiente.getUTCDate()),
  };
}

export function formatearFechaHoraMexico(valor) {
  const fecha = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(fecha.getTime())) return "";
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: ZONA_MEXICO,
    dateStyle: "short",
    timeStyle: "short",
  }).format(fecha);
}

/** Date object para defaults Mongoose de campos que representan días civiles. */
export function fechaHoyCalendarioMexicoDate() {
  return parseFechaCalendario(fechaHoyCalendarioMexico());
}

/** Rango [inicio, fin) de un mes civil en la zona America/Mexico_City. */
export function rangoMesMexico(anio, mes) {
  const y = Number(anio);
  const m = Number(mes);
  const siguiente = new Date(Date.UTC(y, m, 1));
  return {
    inicio: mexicoLocalAUTC(y, m, 1),
    fin: mexicoLocalAUTC(
      siguiente.getUTCFullYear(),
      siguiente.getUTCMonth() + 1,
      1
    ),
  };
}
