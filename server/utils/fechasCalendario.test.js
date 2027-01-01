import test from "node:test";
import assert from "node:assert/strict";
import {
  parseFechaCalendario,
  fechaCalendarioConDia,
  rangoMesCalendario,
  parseFechaHoraMexico,
  fechaCalendarioMexico,
  rangoDiaMexico,
  rangoMesMexico,
  fechaHoyCalendarioMexico,
} from "./fechasCalendario.js";

test("una fecha civil se conserva como medianoche UTC", () => {
  const fecha = parseFechaCalendario("2026-09-01");
  assert.equal(fecha.toISOString(), "2026-09-01T00:00:00.000Z");
});

test("rechaza fechas civiles imposibles y acepta años bisiestos", () => {
  assert.equal(parseFechaCalendario("2026-02-29"), null);
  assert.equal(parseFechaCalendario("2028-02-29").toISOString(), "2028-02-29T00:00:00.000Z");
});

test("ajusta el día de vencimiento al último día del mes sin cambiar el periodo", () => {
  assert.equal(fechaCalendarioConDia("2026-02-10", 31).toISOString(), "2026-02-28T00:00:00.000Z");
  assert.equal(fechaCalendarioConDia("2028-02-10", 29).toISOString(), "2028-02-29T00:00:00.000Z");
  assert.equal(fechaCalendarioConDia("2026-09-10", 15).toISOString(), "2026-09-15T00:00:00.000Z");
  assert.equal(fechaCalendarioConDia("2026-09-10", 0), null);
});

test("el rango de septiembre incluye el día 1 y excluye el 1 de octubre", () => {
  const rango = rangoMesCalendario(2026, 9);
  const primero = parseFechaCalendario("2026-09-01");
  const octubre = parseFechaCalendario("2026-10-01");
  assert.ok(primero >= rango.inicio && primero < rango.fin);
  assert.ok(!(octubre >= rango.inicio && octubre < rango.fin));
});

test("un datetime-local se interpreta como hora de Ciudad de México", () => {
  assert.equal(
    parseFechaHoraMexico("2026-09-01T09:30").toISOString(),
    "2026-09-01T15:30:00.000Z"
  );
});

test("un ISO con offset conserva el instante absoluto", () => {
  assert.equal(
    parseFechaHoraMexico("2026-09-01T09:30:00-06:00").toISOString(),
    "2026-09-01T15:30:00.000Z"
  );
});

test("rechaza fechas y horas locales imposibles", () => {
  assert.equal(parseFechaHoraMexico("2026-02-31T09:30"), null);
  assert.equal(parseFechaHoraMexico("2026-09-01T24:00"), null);
  assert.equal(parseFechaHoraMexico("2026-09-01T09:75"), null);
  assert.equal(parseFechaHoraMexico("2026-09-01T09:30texto"), null);
  assert.equal(parseFechaHoraMexico("2026-02-31T09:30:00-06:00"), null);
});

test("la fecha civil en México cambia exactamente a medianoche local", () => {
  assert.equal(fechaCalendarioMexico("2026-09-01T05:59:59.000Z"), "2026-08-31");
  assert.equal(fechaCalendarioMexico("2026-09-01T06:00:00.000Z"), "2026-09-01");
});

test("el rango diario de México usa límites locales y fin exclusivo", () => {
  const rango = rangoDiaMexico(new Date("2026-09-01T12:00:00.000Z"));
  assert.equal(rango.inicio.toISOString(), "2026-09-01T06:00:00.000Z");
  assert.equal(rango.fin.toISOString(), "2026-09-02T06:00:00.000Z");
});

test("los rangos mensuales respetan cambios históricos de horario", () => {
  const abril2021 = rangoMesMexico(2021, 4);
  assert.equal(abril2021.inicio.toISOString(), "2021-04-01T06:00:00.000Z");
  assert.equal(abril2021.fin.toISOString(), "2021-05-01T05:00:00.000Z");
});

test("la fecha actual se expresa en formato calendario ISO", () => {
  assert.match(fechaHoyCalendarioMexico(), /^\d{4}-\d{2}-\d{2}$/);
});
