import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import reagendacionesRoutes from "./reagendaciones.js";
import Reagendacion from "../models/Reagendacion.js";
import Asistencia from "../models/Asistencia.js";
import Grupo from "../models/Grupo.js";
import Counter from "../models/Counter.js";

const mongoUri = process.env.MONGODB_TEST_URI;

test("reagendaciones: replay concurrente no duplica movimiento ni asistencias", { skip: !mongoUri }, async () => {
  await mongoose.connect(mongoUri);
  await Promise.all([Reagendacion.createIndexes(), Asistencia.createIndexes(), Grupo.createIndexes(), Counter.createIndexes()]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: "test-rescheduler", rol: "admin", usuario: "test-rescheduler" };
    next();
  });
  app.use("/reagendaciones", reagendacionesRoutes);
  const server = app.listen(0);
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}/reagendaciones`;
  const idAlumno = "ALU-TEST-RESCHEDULE";
  const idGrupo = "GRU-TEST-RESCHEDULE";
  const payload = {
    idAlumno,
    nombreAlumno: "Alumno de prueba",
    idGrupoOrigen: idGrupo,
    idGrupoNuevo: idGrupo,
    fechaHoraOriginal: "2027-01-13T10:00:00",
    fechaHoraNueva: "2027-01-20T11:00:00",
    tipoReagendacion: "temporal",
    modalidad: "Presencial",
    comentario: "Prueba de idempotencia",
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
    await Promise.all([
      Reagendacion.deleteMany({ idAlumno }),
      Asistencia.deleteMany({ idAlumno }),
      Grupo.deleteMany({ IdGrupo: idGrupo }),
    ]);
    await Grupo.create({
      IdGrupo: idGrupo,
      idCurso: "CUR-TEST",
      nombreCurso: "Curso de prueba",
      diaClase: "Miércoles",
      horaClase: "10:00",
      duracionClase: "1:30 hr",
      idProfesor: "PROF-TEST",
      nombreProfesor: "Profesor de prueba",
      Estatus: "Activo",
    });

    const key = randomUUID();
    const [first, retry] = await Promise.all([send(key), send(key)]);
    assert.ok([200, 201].includes(first.response.status), JSON.stringify(first.body));
    assert.ok([200, 201].includes(retry.response.status), JSON.stringify(retry.body));
    assert.equal(first.body._id, retry.body._id);
    assert.equal(await Reagendacion.countDocuments({ idAlumno }), 1);
    assert.equal(await Asistencia.countDocuments({ idAlumno }), 2);

    const conflict = await send(key, { ...payload, fechaHoraNueva: "2027-01-20T12:00:00" });
    assert.equal(conflict.response.status, 409);
    assert.equal(conflict.body.code, "IDEMPOTENCY_KEY_REUSED");
    assert.equal(await Reagendacion.countDocuments({ idAlumno }), 1);
    assert.equal(await Asistencia.countDocuments({ idAlumno }), 2);
  } finally {
    await Promise.all([
      Reagendacion.deleteMany({ idAlumno }),
      Asistencia.deleteMany({ idAlumno }),
      Grupo.deleteMany({ IdGrupo: idGrupo }),
    ]);
    await Counter.deleteOne({ nombre: "reagendacion" });
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }
});
