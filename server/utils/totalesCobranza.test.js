import test from "node:test";
import assert from "node:assert/strict";
import { calcularTotalesCobranza } from "./totalesCobranza.js";

const pago = (id, saldo, pagado, activo = true) => ({
  id,
  activo,
  periodosMensuales: [{
    vencimiento: "2027-01-10T00:00:00.000Z",
    saldo,
    pagado,
  }],
});

test("calcula totales sobre todos los registros, no solo una página", () => {
  const todos = [
    pago("A", 100, 200),
    pago("B", 300, 0),
    pago("C", 50, 150),
  ];
  const primeraPagina = todos.slice(0, 2);
  assert.deepEqual(calcularTotalesCobranza(todos, 1, 2027), {
    totalPorRecolectar: 450,
    totalRecolectado: 350,
  });
  assert.notDeepEqual(
    calcularTotalesCobranza(primeraPagina, 1, 2027),
    calcularTotalesCobranza(todos, 1, 2027)
  );
});

test("excluye alumnos inactivos y periodos de otros meses", () => {
  const resultado = calcularTotalesCobranza([
    pago("A", 100, 200, false),
    {
      id: "B",
      activo: true,
      periodosMensuales: [{ vencimiento: "2027-02-10T00:00:00.000Z", saldo: 50, pagado: 25 }],
    },
  ], 1, 2027);
  assert.deepEqual(resultado, { totalPorRecolectar: 0, totalRecolectado: 0 });
});
