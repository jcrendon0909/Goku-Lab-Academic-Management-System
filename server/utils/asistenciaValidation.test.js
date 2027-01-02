import test from "node:test";
import assert from "node:assert/strict";
import { validarFormatoRegistrosAsistencia } from "./asistenciaValidation.js";

test("acepta registros regulares válidos", () => {
  assert.equal(
    validarFormatoRegistrosAsistencia([
      { idAlumno: "ALU001", estado: "presente", tipoRegistro: "regular" },
      { idAlumno: "ALU002", estado: "ausente" },
    ]),
    null
  );
});

test("acepta una reagendación solo si incluye su identificador", () => {
  assert.equal(
    validarFormatoRegistrosAsistencia([
      { idAlumno: "ALU001", estado: "presente", tipoRegistro: "reagendacion", idReagendacion: "REAG-1" },
    ]),
    null
  );
  assert.match(
    validarFormatoRegistrosAsistencia([
      { idAlumno: "ALU001", tipoRegistro: "reagendacion" },
    ]),
    /identificador de reagendación/
  );
});

test("rechaza alumnos sin ID, estados desconocidos y tipos inválidos", () => {
  assert.match(validarFormatoRegistrosAsistencia([{ estado: "presente" }]), /alumno válido/);
  assert.match(validarFormatoRegistrosAsistencia([{ idAlumno: "ALU001", estado: "desconocido" }]), /Estado/);
  assert.match(validarFormatoRegistrosAsistencia([{ idAlumno: "ALU001", tipoRegistro: "extra" }]), /Tipo de registro/);
});

test("rechaza duplicados dentro de una misma lista", () => {
  assert.match(
    validarFormatoRegistrosAsistencia([
      { idAlumno: "ALU001", tipoRegistro: "regular" },
      { idAlumno: "ALU001", tipoRegistro: "regular" },
    ]),
    /duplicados/
  );
});
