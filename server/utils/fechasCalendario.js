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
