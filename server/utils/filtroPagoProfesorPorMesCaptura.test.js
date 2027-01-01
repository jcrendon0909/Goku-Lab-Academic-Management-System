import test from "node:test";
import assert from "node:assert/strict";
import { filtroPagoProfesorPorMesCaptura } from "./filtroPagoProfesorPorMesCaptura.js";

test("reconoce nómina por createdAt y no por fecha editable del periodo trabajado", () => {
  const inicio = new Date("2026-12-01T00:00:00.000Z");
  const fin = new Date("2027-01-01T00:00:00.000Z");
  assert.deepEqual(filtroPagoProfesorPorMesCaptura(inicio, fin), {
    createdAt: { $gte: inicio, $lt: fin },
    activo: { $ne: false },
  });
});

test("usa límite final exclusivo para evitar doble conteo entre meses", () => {
  const inicio = new Date("2026-08-01T00:00:00.000Z");
  const fin = new Date("2026-09-01T00:00:00.000Z");
  const filtro = filtroPagoProfesorPorMesCaptura(inicio, fin);
  assert.equal(filtro.createdAt.$gte.toISOString(), "2026-08-01T00:00:00.000Z");
  assert.equal(filtro.createdAt.$lt.toISOString(), "2026-09-01T00:00:00.000Z");
});
