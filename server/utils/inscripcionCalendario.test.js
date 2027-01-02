import test from "node:test";
import assert from "node:assert/strict";
import { inscripcionCuentaParaCalendario } from "./inscripcionCalendario.js";

const hoy = "2027-01-01";

test("inscripción activa cuenta desde su fecha de inicio", () => {
  assert.equal(inscripcionCuentaParaCalendario({ estatus: "Activa", fechaInscripcion: "2026-12-01" }, hoy), true);
  assert.equal(inscripcionCuentaParaCalendario({ estatus: "Activa", fechaInscripcion: "2027-01-02" }, hoy), false);
  assert.equal(inscripcionCuentaParaCalendario({ estatus: "active", fechaInscripcion: "2026-12-01" }, hoy), true);
});

test("baja e inactiva no cuentan como alumnos vigentes", () => {
  assert.equal(inscripcionCuentaParaCalendario({ estatus: "Baja" }, hoy), false);
  assert.equal(inscripcionCuentaParaCalendario({ estatus: "Inactiva" }, hoy), false);
});

test("finalizada solo cuenta hasta su fecha fin inclusive", () => {
  assert.equal(inscripcionCuentaParaCalendario({ estatus: "Finalizada", fechaFin: "2027-01-01" }, hoy), true);
  assert.equal(inscripcionCuentaParaCalendario({ estatus: "Finalizada", fechaFin: "2026-12-31" }, hoy), false);
  assert.equal(inscripcionCuentaParaCalendario({ estatus: "Finalizada" }, hoy), false);
});

test("estatus desconocido no se considera inscripción vigente", () => {
  assert.equal(inscripcionCuentaParaCalendario({ estatus: "Archivada" }, hoy), false);
});
