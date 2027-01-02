import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import cursosVeranoRoutes from "./cursosVerano.js";
import CursoVerano from "../models/CursoVerano.js";
import InscripcionVerano from "../models/InscripcionVerano.js";
import PagoExperience from "../models/PagoExperience.js";

const mongoUri = process.env.MONGODB_TEST_URI;

test("inscripción de verano: replay concurrente no duplica inscripción ni cobro inicial", { skip: !mongoUri }, async () => {
  await mongoose.connect(mongoUri);
  await Promise.all([CursoVerano.createIndexes(), InscripcionVerano.createIndexes(), PagoExperience.createIndexes()]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: "test-summer-enrollment", rol: "admin", usuario: "test-summer-enrollment" };
    next();
  });
  app.use("/cursos-verano", cursosVeranoRoutes);
  const server = app.listen(0);
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/cursos-verano`;
  const cursoId = "CV-TEST-IDEMPOTENCY-ENROLLMENT";
  const idAlumno = "ALU-TEST-IDEMPOTENCY-ENROLLMENT";
  const payload = {
    idAlumno,
    nombreAlumno: "Alumno de prueba Experiences",
    montoPago: 1250,
    montoTotal: 5000,
    semanasPagadas: 2,
    fechaInicio: "2027-01-10",
    fechaFin: "2027-01-24",
    fechaPago: "2027-01-02",
    notas: "Prueba de idempotencia de inscripción de verano",
  };
  const send = async (key, data = payload) => {
    const response = await fetch(`${base}/${cursoId}/inscripciones`, {
      method: "POST",
      headers: { "content-type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify(data),
    });
    return { response, body: await response.json() };
  };
  const scope = `test-summer-enrollment:POST:/cursos-verano/${cursoId}/inscripciones`;

  try {
    await Promise.all([
      CursoVerano.deleteMany({ idCursoVerano: cursoId }),
      InscripcionVerano.deleteMany({ idempotencyScope: scope }),
    ]);
    await PagoExperience.deleteMany({ idCursoVerano: cursoId });
    await CursoVerano.create({
      idCursoVerano: cursoId,
      nombre: "Curso de verano de prueba",
      modalidad: "verano",
      año: 2027,
      fechaInicio: new Date("2027-01-10T00:00:00.000Z"),
      fechaFin: new Date("2027-02-20T00:00:00.000Z"),
      estatus: "activo",
    });

    const key = randomUUID();
    const [first, retry] = await Promise.all([send(key), send(key)]);
    assert.ok([200, 201].includes(first.response.status), JSON.stringify(first.body));
    assert.ok([200, 201].includes(retry.response.status), JSON.stringify(retry.body));
    assert.equal(first.body._id, retry.body._id);
    assert.equal(await InscripcionVerano.countDocuments({ idempotencyScope: scope }), 1);
    assert.equal(await PagoExperience.countDocuments({ idCursoVerano: cursoId }), 1);
    assert.equal(retry.body.totalPagado, payload.montoPago);

    const conflict = await send(key, { ...payload, montoPago: 1400 });
    assert.equal(conflict.response.status, 409);
    assert.equal(conflict.body.code, "IDEMPOTENCY_KEY_REUSED");
    assert.equal(await InscripcionVerano.countDocuments({ idempotencyScope: scope }), 1);
    assert.equal(await PagoExperience.countDocuments({ idCursoVerano: cursoId }), 1);
  } finally {
    await Promise.all([
      PagoExperience.deleteMany({ idCursoVerano: cursoId }),
      InscripcionVerano.deleteMany({ idempotencyScope: scope }),
      CursoVerano.deleteMany({ idCursoVerano: cursoId }),
    ]);
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }
});
