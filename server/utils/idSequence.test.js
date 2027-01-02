import test from "node:test";
import assert from "node:assert/strict";
import { maxNumericIdSuffix } from "./idSequence.js";

test("obtiene el máximo numérico y no el máximo lexicográfico", () => {
  assert.equal(maxNumericIdSuffix(["ALU9", "ALU126", "ALU177", "ALU25"], "ALU"), 177);
});

test("ignora prefijos y sufijos que no son identificadores válidos", () => {
  assert.equal(maxNumericIdSuffix(["ALU12", "PROF999", "ALU-13", "ALU12A", null], "ALU"), 12);
});

test("devuelve cero cuando no hay identificadores válidos", () => {
  assert.equal(maxNumericIdSuffix([], "ALU"), 0);
  assert.equal(maxNumericIdSuffix(["PROF003"], "ALU"), 0);
});
