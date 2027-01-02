import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import profesoresRoutes from "./profesores.js";
import Profesor from "../models/Profesor.js";
import Usuario from "../models/Usuario.js";
import Counter from "../models/Counter.js";

const mongoUri = process.env.MONGODB_TEST_URI;

test("profesor y usuario opcional: replay concurrente no duplica los documentos", { skip: !mongoUri }, async () => {
  await mongoose.connect(mongoUri);
  await Promise.all([Profesor.createIndexes(), Usuario.createIndexes(), Counter.createIndexes()]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: "test-professor-creation", rol: "admin", usuario: "test-professor-creation" };
    next();
  });
  app.use("/profesores", profesoresRoutes);
  const server = app.listen(0);
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}/profesores`;
  const username = `test-prof-${randomUUID().slice(0, 8)}`;
  const scope = "test-professor-creation:POST:/profesores";
  const payload = {
    nombre: "Profesor de integración",
    telefono: "5550000000",
    email: "profesor-test@gokulab.invalid",
    tipoPago: "fijo_mensual",
    salarioMensual: 5000,
    estatus: "Activo",
    crearUsuario: true,
    usuario: username,
    password: "ClaveTemporal-Prueba-123!",
  };
  const send = async (key, data = payload) => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify(data),
    });
    return { response, body: await response.json() };
  };

  try {
    await Profesor.deleteMany({ idempotencyScope: scope });
    await Usuario.deleteMany({ usuario: username });
    const key = randomUUID();
    const [first, retry] = await Promise.all([send(key), send(key)]);
    assert.ok([200, 201].includes(first.response.status), JSON.stringify(first.body));
    assert.ok([200, 201].includes(retry.response.status), JSON.stringify(retry.body));
    assert.equal(first.body.idProfesor, retry.body.idProfesor);
    assert.equal(await Profesor.countDocuments({ idempotencyScope: scope }), 1);
    assert.equal(await Usuario.countDocuments({ usuario: username }), 1);

    const conflict = await send(key, { ...payload, password: "OtraClaveTemporal-456!" });
    assert.equal(conflict.response.status, 409);
    assert.equal(conflict.body.code, "IDEMPOTENCY_KEY_REUSED");
    assert.equal(await Profesor.countDocuments({ idempotencyScope: scope }), 1);
    assert.equal(await Usuario.countDocuments({ usuario: username }), 1);
  } finally {
    await Promise.all([
      Profesor.deleteMany({ idempotencyScope: scope }),
      Usuario.deleteMany({ usuario: username }),
    ]);
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }
});
