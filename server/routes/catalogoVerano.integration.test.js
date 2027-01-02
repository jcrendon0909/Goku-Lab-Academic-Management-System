import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import cursosVeranoRoutes from "./cursosVerano.js";
import CursoVerano from "../models/CursoVerano.js";
import AsignacionProfesorVerano from "../models/AsignacionProfesorVerano.js";

const mongoUri = process.env.MONGODB_TEST_URI;

test("catálogo de verano: cursos y asignaciones repiten de forma segura", { skip: !mongoUri }, async () => {
  await mongoose.connect(mongoUri);
  await Promise.all([CursoVerano.createIndexes(), AsignacionProfesorVerano.createIndexes()]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: "test-summer-catalog", rol: "admin", usuario: "test-summer-catalog" };
    next();
  });
  app.use("/cursos-verano", cursosVeranoRoutes);
  const server = app.listen(0);
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/cursos-verano`;
  const courseScope = "test-summer-catalog:POST:/cursos-verano";
  const assignmentScope = "test-summer-catalog:POST:/cursos-verano/asignaciones";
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
      CursoVerano.deleteMany({ idempotencyScope: courseScope }),
      AsignacionProfesorVerano.deleteMany({ idempotencyScope: assignmentScope }),
    ]);
    const coursePayload = {
      nombre: "Curso de verano idempotencia",
      modalidad: "verano",
      año: 2027,
      fechaInicio: "2027-06-01T00:00:00.000Z",
      fechaFin: "2027-07-15T00:00:00.000Z",
      descripcion: "Prueba de alta idempotente",
      estatus: "activo",
      profesorPrincipal: "",
    };
    const courseKey = randomUUID();
    const [courseA, courseB] = await Promise.all([
      send("/", courseKey, coursePayload),
      send("/", courseKey, coursePayload),
    ]);
    assert.ok([200, 201].includes(courseA.response.status), JSON.stringify(courseA.body));
    assert.ok([200, 201].includes(courseB.response.status), JSON.stringify(courseB.body));
    assert.equal(courseA.body._id, courseB.body._id);
    assert.equal(await CursoVerano.countDocuments({ idempotencyScope: courseScope }), 1);
    const courseConflict = await send("/", courseKey, { ...coursePayload, descripcion: "Datos distintos" });
    assert.equal(courseConflict.response.status, 409);
    assert.equal(courseConflict.body.code, "IDEMPOTENCY_KEY_REUSED");

    const assignmentPayload = {
      idCursoVerano: courseA.body.idCursoVerano,
      idProfesor: "PROF-TEST-SUMMER-CATALOG",
      nombreProfesor: "Profesor de prueba",
      dias: [1, 3, 5],
      horasPorDia: 2,
      costoHora: 250,
      semanas: 4,
    };
    const assignmentKey = randomUUID();
    const [assignmentA, assignmentB] = await Promise.all([
      send("/asignaciones", assignmentKey, assignmentPayload),
      send("/asignaciones", assignmentKey, assignmentPayload),
    ]);
    assert.ok([200, 201].includes(assignmentA.response.status), JSON.stringify(assignmentA.body));
    assert.ok([200, 201].includes(assignmentB.response.status), JSON.stringify(assignmentB.body));
    assert.equal(assignmentA.body._id, assignmentB.body._id);
    assert.equal(await AsignacionProfesorVerano.countDocuments({ idempotencyScope: assignmentScope }), 1);

    const assignmentConflict = await send("/asignaciones", assignmentKey, { ...assignmentPayload, horasPorDia: 3 });
    assert.equal(assignmentConflict.response.status, 409);
    assert.equal(assignmentConflict.body.code, "IDEMPOTENCY_KEY_REUSED");
    const businessDuplicate = await send("/asignaciones", randomUUID(), { ...assignmentPayload, horasPorDia: 3 });
    assert.equal(businessDuplicate.response.status, 409);
    assert.equal(businessDuplicate.body.code, "ASSIGNMENT_ALREADY_EXISTS");
  } finally {
    const courses = await CursoVerano.find({ idempotencyScope: courseScope }).select("idCursoVerano").lean();
    const ids = courses.map(x => x.idCursoVerano);
    await Promise.all([
      AsignacionProfesorVerano.deleteMany({ idempotencyScope: assignmentScope }),
      AsignacionProfesorVerano.deleteMany({ idCursoVerano: { $in: ids } }),
      CursoVerano.deleteMany({ idCursoVerano: { $in: ids } }),
    ]);
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }
});
