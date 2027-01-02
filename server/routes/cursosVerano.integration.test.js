import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import cursosVeranoRoutes from "./cursosVerano.js";
import InscripcionVerano from "../models/InscripcionVerano.js";
import PagoExperience from "../models/PagoExperience.js";

const mongoUri = process.env.MONGODB_TEST_URI;

test("pagos Experiences: replay idempotente, payload conflictivo y duplicados entre sesiones", {
  skip: !mongoUri,
}, async () => {
  await mongoose.connect(mongoUri);
  await PagoExperience.createIndexes();

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { rol: "admin", usuario: "test-experiences" };
    next();
  });
  app.use("/cursos-verano", cursosVeranoRoutes);

  const server = app.listen(0);
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}/cursos-verano/inscripciones`;

  const limpiar = async () => {
    await Promise.all([
      PagoExperience.deleteMany({}),
      InscripcionVerano.deleteMany({}),
    ]);
  };

  const preparar = async (sufijo) => InscripcionVerano.create({
    idCursoVerano: `TEST-CV-${sufijo}`,
    idAlumno: `TEST-ALU-${sufijo}`,
    nombreAlumno: "Alumno Experiences de integración",
    montoPago: 0,
    semanasPagadas: 1,
    fechaInicio: new Date("2027-01-15T00:00:00.000Z"),
    fechaFin: new Date("2027-01-22T00:00:00.000Z"),
    usaHistorialPagos: false,
  });

  const enviar = async (inscripcion, key, overrides = {}) => {
    const headers = { "content-type": "application/json" };
    if (key) headers["Idempotency-Key"] = key;
    const response = await fetch(`${baseUrl}/${inscripcion._id}/pagos`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        montoPago: 500,
        fechaPago: "2027-01-15",
        metodoPago: "Efectivo",
        referencia: "RECIBO-TEST",
        notas: "Pago de prueba",
        reemplazarHistorico: false,
        confirmarPosibleDuplicado: false,
        ...overrides,
      }),
    });
    return { response, body: await response.json() };
  };

  try {
    await limpiar();

    // El mismo intento concurrente con la misma clave crea un solo movimiento.
    const idempotente = await preparar("IDEM");
    const clave = randomUUID();
    const [primero, reintento] = await Promise.all([
      enviar(idempotente, clave),
      enviar(idempotente, clave),
    ]);
    assert.ok([200, 201].includes(primero.response.status), JSON.stringify(primero.body));
    assert.ok([200, 201].includes(reintento.response.status), JSON.stringify(reintento.body));
    assert.equal(primero.body.pago?._id || primero.body._id, reintento.body.pago?._id || reintento.body._id);
    assert.ok(primero.body.replayed || reintento.body.replayed);
    assert.equal(await PagoExperience.countDocuments({ inscripcionId: idempotente._id }), 1);

    // Reutilizar una clave con un payload distinto se rechaza y no duplica el movimiento.
    const conflicto = await enviar(idempotente, clave, { montoPago: 700 });
    assert.equal(conflicto.response.status, 409, JSON.stringify(conflicto.body));
    assert.equal(conflicto.body.code, "IDEMPOTENCY_KEY_REUSED");
    assert.equal(await PagoExperience.countDocuments({ inscripcionId: idempotente._id }), 1);

    // Dos sesiones con claves distintas y el mismo cobro activan la confirmación de duplicado.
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
    assert.equal(await PagoExperience.countDocuments({ inscripcionId: dosSesiones._id }), 1);

    const confirmada = await enviar(dosSesiones, claveBloqueada, { confirmarPosibleDuplicado: true });
    assert.equal(confirmada.response.status, 201, JSON.stringify(confirmada.body));
    assert.equal(await PagoExperience.countDocuments({ inscripcionId: dosSesiones._id }), 2);

    // Los clientes anteriores sin cabecera siguen siendo compatibles y reciben protección
    // contra movimientos similares recientes.
    const clienteAnterior = await preparar("LEGACY");
    const sinClave = await enviar(clienteAnterior, null);
    assert.equal(sinClave.response.status, 201, JSON.stringify(sinClave.body));
    const duplicadoLegacy = await enviar(clienteAnterior, null);
    assert.equal(duplicadoLegacy.response.status, 409, JSON.stringify(duplicadoLegacy.body));
    assert.equal(duplicadoLegacy.body.code, "POSSIBLE_DUPLICATE");
    const pagoLegacy = await PagoExperience.findOne({ inscripcionId: clienteAnterior._id });
    assert.equal(pagoLegacy.idempotencyKey, undefined);
  } finally {
    await limpiar();
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  }
});
