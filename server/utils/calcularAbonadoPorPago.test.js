import test from "node:test";
import assert from "node:assert/strict";
import { calcularAbonadoPorPago } from "./calcularAbonadoPorPago.js";

test("conserva el cálculo legacy para abonos históricos", () => {
  const resultado = calcularAbonadoPorPago([
    { pagoId: "P-1", montoAbono: 500 },
    { pagoId: "P-1", montoAbono: 250 },
    { pagoId: "P-2", montoAbono: 0 },
  ]);
  assert.equal(resultado.get("P-1"), 750);
  assert.equal(resultado.has("P-2"), false);
});

test("asigna el efectivo a los periodos explícitos y no al pago ancla", () => {
  const resultado = calcularAbonadoPorPago([
    {
      pagoId: "P-ENERO",
      montoAbono: 3000,
      esquemaAplicacion: "periodos",
      aplicaciones: [
        { pagoId: "P-FEBRERO", montoAplicado: 1500 },
        { pagoId: "P-MARZO", montoAplicado: 1500 },
      ],
    },
  ]);
  assert.equal(resultado.has("P-ENERO"), false);
  assert.equal(resultado.get("P-FEBRERO"), 1500);
  assert.equal(resultado.get("P-MARZO"), 1500);
});

test("suma aplicaciones posteriores de crédito al mismo periodo sin duplicar el efectivo", () => {
  const resultado = calcularAbonadoPorPago([
    {
      pagoId: "P-ENERO",
      montoAbono: 3000,
      esquemaAplicacion: "periodos",
      aplicaciones: [{ pagoId: "P-FEBRERO", montoAplicado: 3000 }],
      // El historial de operación replica la auditoría; no debe sumarse otra vez.
      operacionesCredito: [{ aplicaciones: [{ pagoId: "P-FEBRERO", montoAplicado: 1000 }] }],
    },
  ]);
  assert.equal(resultado.get("P-FEBRERO"), 3000);
  assert.equal(resultado.has("P-ENERO"), false);
});

test("ignora movimientos inactivos e importes inválidos", () => {
  const resultado = calcularAbonadoPorPago([
    { pagoId: "P-1", montoAbono: 999, activo: false },
    { pagoId: "P-2", montoAbono: "no-numérico" },
    { pagoId: "P-3", montoAbono: -10 },
  ]);
  assert.equal(resultado.size, 0);
});
