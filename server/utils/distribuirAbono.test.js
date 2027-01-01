import test from "node:test";
import assert from "node:assert/strict";
import { distribuirAbonoEntrePeriodos, calcularImporteNetoPeriodo } from "./distribuirAbono.js";

const periodos = [
  { pagoId: "ALU1-GRU1-2027-01", fechaInicioPago: "2027-01-05", montoPendiente: 1500 },
  { pagoId: "ALU1-GRU1-2027-02", fechaInicioPago: "2027-02-05", montoPendiente: 1500 },
  { pagoId: "ALU1-GRU1-2027-03", fechaInicioPago: "2027-03-05", montoPendiente: 1500 },
];

test("un cobro de dos mensualidades cubre dos periodos sin duplicar el importe", () => {
  const resultado = distribuirAbonoEntrePeriodos({ montoAbono: 3000, periodos });
  assert.deepEqual(resultado.aplicaciones, [
    { pagoId: periodos[0].pagoId, montoAplicado: 1500 },
    { pagoId: periodos[1].pagoId, montoAplicado: 1500 },
  ]);
  assert.equal(resultado.montoAplicado, 3000);
  assert.equal(resultado.saldoNoAplicado, 0);
});

test("un cobro parcial del tercer periodo se aplica después de cubrir los anteriores", () => {
  const resultado = distribuirAbonoEntrePeriodos({ montoAbono: 4000, periodos });
  assert.deepEqual(resultado.aplicaciones, [
    { pagoId: periodos[0].pagoId, montoAplicado: 1500 },
    { pagoId: periodos[1].pagoId, montoAplicado: 1500 },
    { pagoId: periodos[2].pagoId, montoAplicado: 1000 },
  ]);
  assert.equal(resultado.saldoNoAplicado, 0);
});

test("respeta saldos parciales existentes y no excede el monto pendiente de cada mes", () => {
  const resultado = distribuirAbonoEntrePeriodos({
    montoAbono: 1800,
    periodos: [
      { ...periodos[0], montoPendiente: 500 },
      { ...periodos[1], montoPendiente: 1500 },
    ],
  });
  assert.deepEqual(resultado.aplicaciones, [
    { pagoId: periodos[0].pagoId, montoAplicado: 500 },
    { pagoId: periodos[1].pagoId, montoAplicado: 1300 },
  ]);
});

test("conserva un excedente cuando ya no hay periodos pendientes disponibles", () => {
  const resultado = distribuirAbonoEntrePeriodos({ montoAbono: 3500, periodos: [periodos[0]] });
  assert.equal(resultado.montoAplicado, 1500);
  assert.equal(resultado.saldoNoAplicado, 2000);
});

test("maneja importes con centavos sin errores de punto flotante", () => {
  const resultado = distribuirAbonoEntrePeriodos({
    montoAbono: 1500.1,
    periodos: [{ ...periodos[0], montoPendiente: 1500.1 }],
  });
  assert.equal(resultado.aplicaciones[0].montoAplicado, 1500.1);
});

test("rechaza importes negativos", () => {
  assert.throws(() => distribuirAbonoEntrePeriodos({ montoAbono: -1, periodos }));
});


test("el descuento se calcula por mensualidad y se distribuye sobre el total neto", () => {
  const mensualidadNeta = calcularImporteNetoPeriodo(1500, 10);
  assert.equal(mensualidadNeta, 1350);
  const resultado = distribuirAbonoEntrePeriodos({
    montoAbono: 2700,
    periodos: [
      { pagoId: "ENE", fechaInicioPago: "2027-01-05", montoPendiente: mensualidadNeta, descuentoPorcentaje: 10 },
      { pagoId: "FEB", fechaInicioPago: "2027-02-05", montoPendiente: mensualidadNeta, descuentoPorcentaje: 10 },
    ],
  });
  assert.deepEqual(resultado.aplicaciones, [
    { pagoId: "ENE", montoAplicado: 1350, descuentoPorcentaje: 10 },
    { pagoId: "FEB", montoAplicado: 1350, descuentoPorcentaje: 10 },
  ]);
  assert.equal(resultado.saldoNoAplicado, 0);
});

test("el cálculo de descuento valida el porcentaje", () => {
  assert.throws(() => calcularImporteNetoPeriodo(1500, 101));
});
