import test from "node:test";
import assert from "node:assert/strict";
import { calcularResumenCargo } from "./resumenCargo.js";

test("calcula el importe neto después de descuento y el efectivo realmente recibido", () => {
  assert.deepEqual(
    calcularResumenCargo({ montoPago: 1000, descuentoAplicado: 50, totalAbonado: 500 }),
    {
      montoOriginal: 1000,
      descuentoAplicado: 50,
      monto: 500,
      pagado: 500,
      saldo: 0,
      status: "Pagado",
    }
  );
});

test("un abono parcial se resta del importe neto con descuento", () => {
  const resumen = calcularResumenCargo({
    montoPago: 1000,
    descuentoAplicado: 50,
    totalAbonado: 200,
  });
  assert.equal(resumen.monto, 500);
  assert.equal(resumen.pagado, 200);
  assert.equal(resumen.saldo, 300);
  assert.equal(resumen.status, "Parcial");
});

test("un pago histórico sin abonos conserva el importe neto como cobrado", () => {
  const resumen = calcularResumenCargo({
    montoPago: 1000,
    descuentoAplicado: 25,
    totalAbonado: 0,
    estatus: "Pagado",
  });
  assert.equal(resumen.monto, 750);
  assert.equal(resumen.pagado, 750);
  assert.equal(resumen.saldo, 0);
});

test("una condonación total tiene importe exigible cero sin inflar el efectivo", () => {
  const resumen = calcularResumenCargo({
    montoPago: 1000,
    descuentoAplicado: 100,
    totalAbonado: 0,
    estatus: "Pagado",
  });
  assert.equal(resumen.monto, 0);
  assert.equal(resumen.pagado, 0);
  assert.equal(resumen.saldo, 0);
  assert.equal(resumen.status, "Pagado");
});

test("los anticipos y sobrepagos conservan el efectivo real registrado", () => {
  const anticipo = calcularResumenCargo({ montoPago: 1000, totalAbonado: 1200, tipoPago: "adelantado" });
  assert.equal(anticipo.pagado, 1200);
  assert.equal(anticipo.saldo, 0);
  assert.equal(anticipo.status, "Pagado");
});
