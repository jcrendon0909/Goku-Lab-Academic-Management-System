import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import pagosProfesoresRoutes from "./pagosProfesores.js";
import PagoProfesor from "../models/PagoProfesor.js";
import Profesor from "../models/Profesor.js";

const mongoUri = process.env.MONGODB_TEST_URI;

test("pagos de profesores: replay idempotente, payload conflictivo y duplicados concurrentes", {
  skip: !mongoUri,
}, async () => {
  await mongoose.connect(mongoUri);
  await PagoProfesor.createIndexes();

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { rol: "admin", usuario: "test-payroll" };
    next();
  });
  app.use("/pagos-profesores", pagosProfesoresRoutes);

  const server = app.listen(0);
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}/pagos-profesores`;

  const limpiar = async () => {
    await Promise.all([PagoProfesor.deleteMany({}), Profesor.deleteMany({})]);
  };
  const preparar = async (sufijo) => Profesor.create({
    idProfesor: `TEST-PROF-${sufijo}`,
    nombre: "Profesor de integración",
    tipoPago: "por_hora",
    salarioPorHora: 100,
    salarioMensual: 0,
    estatus: "Activo",
  });
  const enviar = async (profesor, key, overrides = {}) => {
    const headers = { "content-type": "application/json" };
    if (key) headers["Idempotency-Key"] = key;
    const response = await fetch(baseUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        idProfesor: profesor.idProfesor,
        fecha: "2027-01-15",
        horasTrabajadas: 2,
        metodoPago: "Transferencia",
        observaciones: "Nómina de prueba",
        confirmarPosibleDuplicado: false,
        ...overrides,
      }),
    });
    return { response, body: await response.json() };
  };

  try {
    await limpiar();

    const mismoIntento = await preparar("IDEM");
    const clave = randomUUID();
    const [primero, reintento] = await Promise.all([
      enviar(mismoIntento, clave),
      enviar(mismoIntento, clave),
    ]);
    assert.ok([200, 201].includes(primero.response.status), JSON.stringify(primero.body));
    assert.ok([200, 201].includes(reintento.response.status), JSON.stringify(reintento.body));
    assert.equal(primero.body.pago?._id || primero.body._id, reintento.body.pago?._id || reintento.body._id);
    assert.ok(primero.body.replayed || reintento.body.replayed);
    assert.equal(await PagoProfesor.countDocuments({ idProfesor: mismoIntento.idProfesor }), 1);

    const conflicto = await enviar(mismoIntento, clave, { horasTrabajadas: 3 });
    assert.equal(conflicto.response.status, 409);
    assert.equal(conflicto.body.code, "IDEMPOTENCY_KEY_REUSED");
    assert.equal(await PagoProfesor.countDocuments({ idProfesor: mismoIntento.idProfesor }), 1);

    const dosSesiones = await preparar("SESIONES");
    const claveA = randomUUID();
    const claveB = randomUUID();
    const [sesionA, sesionB] = await Promise.all([
      enviar(dosSesiones, claveA),
      enviar(dosSesiones, claveB),
    ]);
    const respuestas = [sesionA, sesionB];
    assert.deepEqual(respuestas.map((item) => item.response.status).sort(), [201, 409]);
    const bloqueada = respuestas.find((item) => item.response.status === 409);
    const claveBloqueada = bloqueada === sesionA ? claveA : claveB;
    assert.equal(bloqueada.body.code, "POSSIBLE_DUPLICATE");
    assert.equal(await PagoProfesor.countDocuments({ idProfesor: dosSesiones.idProfesor }), 1);

    const confirmada = await enviar(dosSesiones, claveBloqueada, { confirmarPosibleDuplicado: true });
    assert.equal(confirmada.response.status, 201, JSON.stringify(confirmada.body));
    assert.equal(await PagoProfesor.countDocuments({ idProfesor: dosSesiones.idProfesor }), 2);

    const legacy = await preparar("LEGACY");
    const sinClave = await enviar(legacy, null);
    assert.equal(sinClave.response.status, 201, JSON.stringify(sinClave.body));
    const repetidoLegacy = await enviar(legacy, null);
    assert.equal(repetidoLegacy.response.status, 409);
    assert.equal(repetidoLegacy.body.code, "POSSIBLE_DUPLICATE");
    assert.equal(await PagoProfesor.countDocuments({ idProfesor: legacy.idProfesor }), 1);
  } finally {
    await limpiar();
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  }
});
