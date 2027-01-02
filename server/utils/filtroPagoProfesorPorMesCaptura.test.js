import test from "node:test";
import assert from "node:assert/strict";
import { filtroPagoProfesorPorMesCaptura } from "./filtroPagoProfesorPorMesCaptura.js";

test("reconoce nómina por el mes civil de captura en Ciudad de México", () => {
  const filtro = filtroPagoProfesorPorMesCaptura(2026, 12);
  assert.equal(filtro.createdAt.$gte.toISOString(), "2026-12-01T06:00:00.000Z");
  assert.equal(filtro.createdAt.$lt.toISOString(), "2027-01-01T06:00:00.000Z");

  // 31-dic 23:30 en Ciudad de México sigue siendo captura de diciembre.
  const capturaUltimaNoche = new Date("2027-01-01T05:30:00.000Z");
  assert.ok(capturaUltimaNoche >= filtro.createdAt.$gte);
  assert.ok(capturaUltimaNoche < filtro.createdAt.$lt);
  assert.deepEqual(filtro.activo, { $ne: false });
});
test("usa límite final exclusivo para evitar doble conteo entre meses", () => {
  const agosto = filtroPagoProfesorPorMesCaptura(2026, 8);
  const septiembre = filtroPagoProfesorPorMesCaptura(2026, 9);
  assert.equal(agosto.createdAt.$gte.toISOString(), "2026-08-01T06:00:00.000Z");
  assert.equal(agosto.createdAt.$lt.toISOString(), "2026-09-01T06:00:00.000Z");
  assert.equal(septiembre.createdAt.$gte.getTime(), agosto.createdAt.$lt.getTime());
});
