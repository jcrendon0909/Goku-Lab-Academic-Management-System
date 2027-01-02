import assert from "node:assert/strict";
import test from "node:test";
import { ESTADOS_INSCRIPCION_CERRADA } from "./estadosInscripcion.js";

test("incluye Baja, Finalizada e Inactiva en los estados cerrados", () => {
  for (const estado of ["Baja", "baja", "BAJA", "Finalizada", "finalizada", "FINALIZADA", "Inactiva", "inactiva", "INACTIVA"]) {
    assert.ok(ESTADOS_INSCRIPCION_CERRADA.includes(estado), estado);
  }
});

test("no clasifica una inscripción activa como cerrada", () => {
  for (const estado of ["Activa", "activa", "ACTIVA"]) {
    assert.ok(!ESTADOS_INSCRIPCION_CERRADA.includes(estado), estado);
  }
});
