import test from "node:test";
import assert from "node:assert/strict";
import { calcularTotalesCobranza } from "./totalesCobranza.js";

const pago = (id, saldo, pagado, activo = true, fechaPagoReal = "2027-01-15T00:00:00.000Z") => ({
  id,
  activo,
  periodosMensuales: [{
    vencimiento: "2027-01-10T00:00:00.000Z",
    saldo,
    pagado,
    status: pagado > 0 && saldo === 0 ? "Pagado" : "Parcial",
    fechaPagoReal,
  }],
});

test("calcula adeudo por vencimiento e ingresos por fecha real de recepción", () => {
  const todos = [
    {
      ...pago("A", 100, 200),
      movimientosAbono: [{ abonoId: "ABO1", montoAbono: 200, fechaAbono: "2027-01-12T00:00:00.000Z" }],
      periodosMensuales: [{ ...pago("A", 100, 200).periodosMensuales[0], abonosAplicados: [{ abonoId: "ABO1" }] }],
    },
    pago("B", 300, 0),
    {
      ...pago("C", 50, 150),
      movimientosAbono: [{ abonoId: "ABO3", montoAbono: 150, fechaAbono: "2027-01-20T00:00:00.000Z" }],
      periodosMensuales: [{ ...pago("C", 50, 150).periodosMensuales[0], abonosAplicados: [{ abonoId: "ABO3" }] }],
    },
  ];
  assert.deepEqual(calcularTotalesCobranza(todos, 1, 2027), {
    totalPorRecolectar: 450,
    totalRecolectado: 350,
  });
  assert.notDeepEqual(
    calcularTotalesCobranza(todos.slice(0, 2), 1, 2027),
    calcularTotalesCobranza(todos, 1, 2027)
  );
});

test("excluye alumnos inactivos y periodos de otros meses", () => {
  const resultado = calcularTotalesCobranza([
    pago("A", 100, 200, false),
    {
      id: "B",
      activo: true,
      periodosMensuales: [{
        vencimiento: "2027-02-10T00:00:00.000Z",
        saldo: 50,
        pagado: 25,
        status: "Parcial",
      }],
    },
  ], 1, 2027);
  assert.deepEqual(resultado, { totalPorRecolectar: 0, totalRecolectado: 0 });
});

test("un anticipo que cubre dos mensualidades se reconoce una sola vez en el mes recibido", () => {
  const anticipo = {
    id: "A",
    activo: true,
    movimientosAbono: [{
      abonoId: "ABO-ANT-1",
      montoAbono: 3000,
      fechaAbono: "2027-01-08T00:00:00.000Z",
    }],
    periodosMensuales: [
      {
        vencimiento: "2027-01-10T00:00:00.000Z",
        saldo: 0,
        pagado: 1500,
        status: "Pagado",
        abonosAplicados: [{ abonoId: "ABO-ANT-1", montoAplicadoPeriodo: 1500 }],
      },
      {
        vencimiento: "2027-02-10T00:00:00.000Z",
        saldo: 0,
        pagado: 1500,
        status: "Pagado",
        abonosAplicados: [{ abonoId: "ABO-ANT-1", montoAplicadoPeriodo: 1500 }],
      },
    ],
  };

  assert.deepEqual(calcularTotalesCobranza([anticipo], 1, 2027), {
    totalPorRecolectar: 0,
    totalRecolectado: 3000,
  });
  assert.deepEqual(calcularTotalesCobranza([anticipo], 2, 2027), {
    totalPorRecolectar: 0,
    totalRecolectado: 0,
  });
});

test("conserva ingresos históricos pagados sin documento Abono", () => {
  const legado = {
    id: "LEGACY",
    activo: true,
    periodosMensuales: [{
      vencimiento: "2026-12-10T00:00:00.000Z",
      saldo: 0,
      pagado: 900,
      status: "Pagado",
      fechaPagoReal: "2027-01-03T00:00:00.000Z",
      abonosAplicados: [],
    }],
    movimientosAbono: [],
  };
  assert.deepEqual(calcularTotalesCobranza([legado], 1, 2027), {
    totalPorRecolectar: 0,
    totalRecolectado: 900,
  });
});

test("deduplica un movimiento repetido en el historial de una inscripción", () => {
  const movimiento = {
    abonoId: "ABO-UNICO",
    montoAbono: 3000,
    fechaAbono: "2027-01-08T00:00:00.000Z",
  };
  const resultado = calcularTotalesCobranza([{
    id: "A",
    activo: true,
    movimientosAbono: [movimiento, { ...movimiento }],
    periodosMensuales: [],
  }], 1, 2027);
  assert.deepEqual(resultado, {
    totalPorRecolectar: 0,
    totalRecolectado: 3000,
  });
});


test("no cuenta como ingreso un cargo histórico pagado con abono de cero", () => {
  const condonado = {
    id: "CONDONADO",
    activo: true,
    movimientosAbono: [],
    periodosMensuales: [{
      vencimiento: "2027-01-10T00:00:00.000Z",
      saldo: 0,
      pagado: 1500,
      status: "Pagado",
      fechaPagoReal: "2027-01-12T00:00:00.000Z",
      abonosAplicados: [],
      tieneAbonosRegistrados: true,
    }],
  };
  assert.deepEqual(calcularTotalesCobranza([condonado], 1, 2027), {
    totalPorRecolectar: 0,
    totalRecolectado: 0,
  });
});
