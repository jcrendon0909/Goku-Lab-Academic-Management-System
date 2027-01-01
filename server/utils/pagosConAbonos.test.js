import test from "node:test";
import assert from "node:assert/strict";
import { extraerPagoIdsConAbonos } from "./pagosConAbonos.js";

test("incluye cargo origen y todas las mensualidades cubiertas por anticipos", () => {
  const ids = extraerPagoIdsConAbonos([
    { pagoId: "ALU1-GRU1-2027-01" },
    {
      pagoId: "ALU2-GRU2-2027-01",
      aplicaciones: [
        { pagoId: "ALU2-GRU2-2027-01", montoAplicado: 1500 },
        { pagoId: "ALU2-GRU2-2027-02", montoAplicado: 1500 },
      ],
    },
    { pagoId: "ALU3-GRU3-2027-01", activo: false },
  ]);
  assert.deepEqual(ids, [
    "ALU1-GRU1-2027-01",
    "ALU2-GRU2-2027-01",
    "ALU2-GRU2-2027-02",
    "ALU3-GRU3-2027-01",
  ]);
});

test("omite identificadores vacíos y elimina duplicados", () => {
  assert.deepEqual(extraerPagoIdsConAbonos([
    { pagoId: "P1", aplicaciones: [{ pagoId: "P1" }, { pagoId: "" }, {}] },
    { aplicaciones: [{ pagoId: "P2" }] },
    {},
  ]), ["P1", "P2"]);
});
