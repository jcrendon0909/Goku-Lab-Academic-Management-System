import test from "node:test";
import assert from "node:assert/strict";
import { obtenerMontoAplicadoAlPago } from "./pagos.js";

test("un anticipo recibido en enero cuenta para la mensualidad de febrero a la que fue aplicado", () => {
  const abonos = [{
    abonoId: "ABO-TEST-1",
    pagoId: "ALU-TEST-GRU-2027-01",
    montoAbono: 3000,
    fechaAbono: new Date("2027-01-15T00:00:00.000Z"),
    esquemaAplicacion: "periodos",
    aplicaciones: [
      { pagoId: "ALU-TEST-GRU-2027-01", montoAplicado: 1500 },
      { pagoId: "ALU-TEST-GRU-2027-02", montoAplicado: 1500 },
    ],
  }];

  assert.equal(obtenerMontoAplicadoAlPago(abonos, "ALU-TEST-GRU-2027-02"), 1500);
  assert.equal(obtenerMontoAplicadoAlPago(abonos, "ALU-TEST-GRU-2027-02", {
    desde: new Date("2027-02-01T00:00:00.000Z"),
    hasta: new Date("2027-02-28T23:59:59.999Z"),
  }), 1500);
});

test("los abonos históricos conservan la atribución por fecha de recepción", () => {
  const abonos = [{
    pagoId: "ALU-TEST-GRU-2027-02",
    montoAbono: 1500,
    fechaAbono: new Date("2027-01-15T00:00:00.000Z"),
  }];

  assert.equal(obtenerMontoAplicadoAlPago(abonos, "ALU-TEST-GRU-2027-02"), 1500);
  assert.equal(obtenerMontoAplicadoAlPago(abonos, "ALU-TEST-GRU-2027-02", {
    desde: new Date("2027-02-01T00:00:00.000Z"),
    hasta: new Date("2027-02-28T23:59:59.999Z"),
  }), 0);
});
