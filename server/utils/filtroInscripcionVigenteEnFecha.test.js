import test from "node:test";
import assert from "node:assert/strict";
import { filtroInscripcionVigenteEnFecha } from "./filtroInscripcionVigenteEnFecha.js";

test("el filtro incluye inscripciones activas y finalizadas vigentes", () => {
  const filtro = filtroInscripcionVigenteEnFecha("2027-01-01");
  assert.deepEqual(filtro.$and[0].$or, [
    { estatus: { $in: ["Activa", "activa", "ACTIVA", "active"] } },
    {
      estatus: { $in: ["Finalizada", "finalizada", "FINALIZADA"] },
      fechaFin: { $gte: new Date("2027-01-01T00:00:00.000Z") },
    },
  ]);
});

test("el filtro excluye inscripciones que comienzan después de la clase", () => {
  const filtro = filtroInscripcionVigenteEnFecha("2027-01-01");
  assert.deepEqual(filtro.$and[1].$or, [
    { fechaInscripcion: { $exists: false } },
    { fechaInscripcion: null },
    { fechaInscripcion: { $lte: new Date("2027-01-01T00:00:00.000Z") } },
  ]);
});

test("rechaza fechas inválidas", () => {
  assert.throws(() => filtroInscripcionVigenteEnFecha("2027-02-30"), /Fecha de consulta/);
});
