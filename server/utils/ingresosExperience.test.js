import test from "node:test";
import assert from "node:assert/strict";
import {
  construirMovimientosIngresosExperience,
  resolverTotalPagadoExperience,
  requiereConfirmacionReemplazoHistorico,
} from "./ingresosExperience.js";

test("recupera el importe y fecha histórica cuando el flag existe pero no hay movimientos", () => {
  const inscripcion = {
    _id: "ins-1",
    idAlumno: "ALU169",
    idCursoVerano: "CV-2026-002",
    montoPago: 12000,
    montoPagoHistoricoSnapshot: 12000,
    createdAt: new Date("2026-07-30T19:16:50.263Z"),
    usaHistorialPagos: true,
  };
  const resultado = construirMovimientosIngresosExperience({
    inscripciones: [inscripcion],
    idsConMovimientos: [],
  });
  assert.equal(resultado.length, 1);
  assert.equal(resultado[0].montoPago, 12000);
  assert.equal(resultado[0].tipoMovimiento, "legacy");
  assert.equal(resultado[0].fechaPago, inscripcion.createdAt);
});

test("prefiere fecha e importe del snapshot histórico", () => {
  const snapshotDate = new Date("2026-07-13T00:00:00.000Z");
  const resultado = construirMovimientosIngresosExperience({
    inscripciones: [{
      _id: "ins-2",
      montoPago: 900,
      montoPagoHistoricoSnapshot: 1600,
      fechaPago: new Date("2026-08-01T00:00:00.000Z"),
      fechaPagoHistoricoSnapshot: snapshotDate,
      createdAt: new Date("2026-08-02T00:00:00.000Z"),
    }],
  });
  assert.equal(resultado[0].montoPago, 1600);
  assert.equal(resultado[0].fechaPago, snapshotDate);
});

test("no duplica el importe histórico si existe cualquier movimiento asociado", () => {
  const resultado = construirMovimientosIngresosExperience({
    pagos: [{
      _id: "pay-1",
      inscripcionId: "ins-3",
      montoPago: 500,
      fechaPago: new Date("2026-07-20T00:00:00.000Z"),
    }],
    inscripciones: [{
      _id: "ins-3",
      montoPago: 12000,
      montoPagoHistoricoSnapshot: 12000,
      createdAt: new Date("2026-07-01T00:00:00.000Z"),
    }],
    idsConMovimientos: ["ins-3"],
  });
  assert.equal(resultado.length, 1);
  assert.equal(resultado[0].montoPago, 500);
  assert.equal(resultado[0].tipoMovimiento, "pago");
});

test("si existe libro de pagos, no usa el importe histórico aunque el total actual sea cero", () => {
  const pagos = new Map([["ins-4", 0]]);
  assert.equal(resolverTotalPagadoExperience({ _id: "ins-4", montoPago: 12000 }, pagos), 0);
});

test("usa montoPago como respaldo cuando no existe snapshot histórico", () => {
  assert.equal(
    resolverTotalPagadoExperience({ _id: "ins-5", montoPago: 2400 }, new Map()),
    2400,
  );
});

test("exige confirmar la conversión si el flag está activo pero el libro está vacío", () => {
  assert.equal(requiereConfirmacionReemplazoHistorico({
    usaHistorialPagos: true,
    montoPagoHistoricoSnapshot: 12000,
  }, 0), true);
});

test("exige confirmar la conversión de una inscripción legacy sin flag", () => {
  assert.equal(requiereConfirmacionReemplazoHistorico({
    usaHistorialPagos: false,
    montoPago: 2400,
    fechaPago: new Date("2026-08-15T00:00:00.000Z"),
  }, 0), true);
});

test("no exige conversión cuando ya existe al menos un movimiento", () => {
  assert.equal(requiereConfirmacionReemplazoHistorico({
    usaHistorialPagos: true,
    montoPagoHistoricoSnapshot: 12000,
  }, 1), false);
});
