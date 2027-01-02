import assert from "node:assert/strict";
import test from "node:test";
import { obtenerInscripcionesConCreditoNoDistribuido } from "./creditosPendientesRevision.js";

test("protege una inscripción cuando un abono histórico excede el cargo de origen", () => {
  const protegidas = obtenerInscripcionesConCreditoNoDistribuido({
    pagos: [{ pagoId: "P1", idAlumno: "A1", grupoId: "G1", montoPago: 1500 }],
    abonos: [{ pagoId: "P1", idAlumno: "A1", grupoId: "G1", montoAbono: 3000 }],
  });
  assert.ok(protegidas.has("A1|G1"));
});

test("no protege una inscripción cuando el abono histórico cubre exactamente el cargo", () => {
  const protegidas = obtenerInscripcionesConCreditoNoDistribuido({
    pagos: [{ pagoId: "P1", idAlumno: "A1", grupoId: "G1", montoPago: 1500 }],
    abonos: [{ pagoId: "P1", idAlumno: "A1", grupoId: "G1", montoAbono: 1500 }],
  });
  assert.ok(!protegidas.has("A1|G1"));
});

test("protege saldos explícitos y anticipos con saldo a favor", () => {
  const protegidas = obtenerInscripcionesConCreditoNoDistribuido({
    pagos: [
      { pagoId: "P1", idAlumno: "A1", grupoId: "G1", montoPago: 1500 },
      { pagoId: "P2", idAlumno: "A2", grupoId: "G2", montoPago: 1500, saldoAFavor: 200 },
    ],
    abonos: [
      { pagoId: "P1", idAlumno: "A1", grupoId: "G1", montoAbono: 1500, saldoNoAplicado: 100 },
    ],
  });
  assert.ok(protegidas.has("A1|G1"));
  assert.ok(protegidas.has("A2|G2"));
});

test("ignora abonos anulados y no confunde aplicaciones explícitas con anticipos legados", () => {
  const protegidas = obtenerInscripcionesConCreditoNoDistribuido({
    pagos: [{ pagoId: "P1", idAlumno: "A1", grupoId: "G1", montoPago: 1500 }],
    abonos: [
      { pagoId: "P1", idAlumno: "A1", grupoId: "G1", montoAbono: 3000, activo: false },
      { pagoId: "P1", idAlumno: "A1", grupoId: "G1", esquemaAplicacion: "periodos", montoAbono: 3000, aplicaciones: [{ pagoId: "P1", montoAplicado: 1500 }, { pagoId: "P2", montoAplicado: 1500 }], saldoNoAplicado: 0 },
    ],
  });
  assert.ok(!protegidas.has("A1|G1"));
});
