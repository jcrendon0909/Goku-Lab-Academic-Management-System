import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import cursosRoutes from "./cursos.js";
import usuariosRoutes from "./usuarios.js";
import Curso from "../models/Curso.js";
import Usuario from "../models/Usuario.js";
import Counter from "../models/Counter.js";

const mongoUri = process.env.MONGODB_TEST_URI;

test("cursos y usuarios: replay concurrente, conflictos y unicidad de negocio", { skip: !mongoUri }, async () => {
  await mongoose.connect(mongoUri);
  await Promise.all([Curso.createIndexes(), Usuario.createIndexes(), Counter.createIndexes()]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: "test-catalog-users", rol: "admin", usuario: "test-catalog-users" };
    next();
  });
  app.use("/cursos", cursosRoutes);
  app.use("/usuarios", usuariosRoutes);
  const server = app.listen(0);
  await once(server, "listening");
  const base = \`http://127.0.0.1:\${server.address().port}\`;
  const courseScope = "test-catalog-users:POST:/cursos";
  const userScope = "test-catalog-users:POST:/usuarios";
  const username = \`test-user-\${randomUUID().slice(0, 8)}\`;
  const send = async (path, key, payload) => {
    const response = await fetch(base + path, {
      method: "POST",
      headers: { "content-type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify(payload),
    });
    return { response, body: await response.json() };
  };

  try {
    await Promise.all([
      Curso.deleteMany({ idempotencyScope: courseScope }),
      Usuario.deleteMany({ idempotencyScope: userScope }),
      Usuario.deleteMany({ usuario: username }),
    ]);

    const coursePayload = {
      nombreCurso: "Curso de prueba idempotencia catálogo",
      precioMensualidad: 1800,
      duracionMeses: 1,
      nivel: "Básico",
      categoria: "Prueba",
      estatus: "Activo",
    };
    const courseKey = randomUUID();
    const [courseA, courseB] = await Promise.all([
      send("/cursos", courseKey, coursePayload),
      send("/cursos", courseKey, coursePayload),
    ]);
    assert.ok([200, 201].includes(courseA.response.status), JSON.stringify(courseA.body));
    assert.ok([200, 201].includes(courseB.response.status), JSON.stringify(courseB.body));
    assert.equal(courseA.body.idCurso, courseB.body.idCurso);
    assert.equal(await Curso.countDocuments({ idempotencyScope: courseScope }), 1);
    const courseConflict = await send("/cursos", courseKey, { ...coursePayload, precioMensualidad: 1900 });
    assert.equal(courseConflict.response.status, 409);
    assert.equal(courseConflict.body.code, "IDEMPOTENCY_KEY_REUSED");
    const duplicateCourse = await send("/cursos", randomUUID(), coursePayload);
    assert.equal(duplicateCourse.response.status, 409);

    const userPayload = {
      usuario: username,
      password: "ClaveTemporal-Usuarios-123!",
      nombreCompleto: "Usuario de prueba",
      rol: "recepcion",
      idProfesor: "",
    };
    const userKey = randomUUID();
    const [userA, userB] = await Promise.all([
      send("/usuarios", userKey, userPayload),
      send("/usuarios", userKey, userPayload),
    ]);
    assert.ok([200, 201].includes(userA.response.status), JSON.stringify(userA.body));
    assert.ok([200, 201].includes(userB.response.status), JSON.stringify(userB.body));
    assert.equal(userA.body._id, userB.body._id);
    assert.equal(await Usuario.countDocuments({ usuario: username }), 1);
    assert.equal(await Usuario.countDocuments({ idempotencyScope: userScope }), 1);
    const userConflict = await send("/usuarios", userKey, { ...userPayload, password: "OtraClave-456!" });
    assert.equal(userConflict.response.status, 409);
    assert.equal(userConflict.body.code, "IDEMPOTENCY_KEY_REUSED");
    const duplicateUser = await send("/usuarios", randomUUID(), userPayload);
    assert.equal(duplicateUser.response.status, 409);
    assert.equal(await Usuario.countDocuments({ usuario: username }), 1);
  } finally {
    await Promise.all([
      Curso.deleteMany({ idempotencyScope: courseScope }),
      Usuario.deleteMany({ idempotencyScope: userScope }),
      Usuario.deleteMany({ usuario: username }),
    ]);
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }
});
