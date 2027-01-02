import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import alumnosRoutes from "./alumnos.js";
import gruposRoutes from "./grupos.js";
import inscripcionesRoutes from "./inscripciones.js";
import Alumno from "../models/Alumno.js";
import Grupo from "../models/Grupo.js";
import Inscripcion from "../models/Inscripcion.js";
import Pago from "../models/Pago.js";
import Counter from "../models/Counter.js";

const mongoUri = process.env.MONGODB_TEST_URI;

test("altas de alumnos, grupos e inscripciones: replay seguro y payload divergente", { skip: !mongoUri }, async () => {
  await mongoose.connect(mongoUri);
  await Promise.all([
    Alumno.createIndexes(), Grupo.createIndexes(), Inscripcion.createIndexes(),
    Pago.createIndexes(), Counter.createIndexes(),
  ]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: "test-creation", rol: "admin", usuario: "test-creation" };
    next();
  });
  app.use("/alumnos", alumnosRoutes);
  app.use("/grupos", gruposRoutes);
  app.use("/inscripciones", inscripcionesRoutes);
  const server = app.listen(0);
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = async (path, key, payload) => {
    const response = await fetch(base + path, {
      method: "POST",
      headers: { "content-type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify(payload),
    });
    return { response, body: await response.json() };
  };
  const idAlumnoScope = "test-creation:POST:/alumnos";
  const grupoScope = "test-creation:POST:/grupos";
  const inscripcionScope = "test-creation:POST:/inscripciones";

  try {
    await Promise.all([
      Alumno.deleteMany({ idempotencyScope: idAlumnoScope }),
      Grupo.deleteMany({ idempotencyScope: grupoScope }),
      Inscripcion.deleteMany({ idempotencyScope: inscripcionScope }),
    ]);

    const alumnoPayload = { nombreAlumno: "Alumno idempotencia integración", telefono: "5550000000", email: "test-idempotencia@gokulab.invalid", descuento: 0 };
    const alumnoKey = randomUUID();
    const [alumnoA, alumnoB] = await Promise.all([
      send("/alumnos", alumnoKey, alumnoPayload),
      send("/alumnos", alumnoKey, alumnoPayload),
    ]);
    assert.ok([200, 201].includes(alumnoA.response.status), JSON.stringify(alumnoA.body));
    assert.ok([200, 201].includes(alumnoB.response.status), JSON.stringify(alumnoB.body));
    assert.equal(alumnoA.body._id, alumnoB.body._id);
    assert.equal(await Alumno.countDocuments({ idempotencyScope: idAlumnoScope }), 1);
    const alumnoConflict = await send("/alumnos", alumnoKey, { ...alumnoPayload, nombreAlumno: "Otro nombre" });
    assert.equal(alumnoConflict.response.status, 409);
    assert.equal(alumnoConflict.body.code, "IDEMPOTENCY_KEY_REUSED");

    const grupoPayload = {
      idCurso: "CUR-TEST-IDEMPOTENCY",
      nombreCurso: "Curso idempotencia integración",
      diaClase: "Lunes",
      horaClase: "10:00",
      duracionClase: "1:30 hr",
      idProfesor: "PROF-TEST-IDEMPOTENCY",
      nombreProfesor: "Profesor de prueba",
      capacidadMaxima: 8,
      Estatus: "Activo",
    };
    const grupoKey = randomUUID();
    const [grupoA, grupoB] = await Promise.all([
      send("/grupos", grupoKey, grupoPayload),
      send("/grupos", grupoKey, grupoPayload),
    ]);
    assert.ok([200, 201].includes(grupoA.response.status), JSON.stringify(grupoA.body));
    assert.ok([200, 201].includes(grupoB.response.status), JSON.stringify(grupoB.body));
    assert.equal(grupoA.body._id, grupoB.body._id);
    assert.equal(await Grupo.countDocuments({ idempotencyScope: grupoScope }), 1);
    const grupoConflict = await send("/grupos", grupoKey, { ...grupoPayload, horaClase: "11:00" });
    assert.equal(grupoConflict.response.status, 409);
    assert.equal(grupoConflict.body.code, "IDEMPOTENCY_KEY_REUSED");

    const alumno = await Alumno.findOne({ idempotencyScope: idAlumnoScope }).lean();
    const grupo = await Grupo.findOne({ idempotencyScope: grupoScope }).lean();
    const inscripcionPayload = {
      idAlumno: alumno.idAlumno,
      nombreAlumno: alumno.nombreAlumno,
      grupoId: grupo.IdGrupo,
      modalidad: "Presencial",
      montoMensualidad: 1500,
      diaPago: 5,
      fechaInicioPago: "2027-01-15",
      fechaInscripcion: "2027-01-02",
      comentarios: "Prueba de replay de inscripción",
    };
    const inscripcionKey = randomUUID();
    const [insA, insB] = await Promise.all([
      send("/inscripciones", inscripcionKey, inscripcionPayload),
      send("/inscripciones", inscripcionKey, inscripcionPayload),
    ]);
    assert.ok([200, 201].includes(insA.response.status), JSON.stringify(insA.body));
    assert.ok([200, 201].includes(insB.response.status), JSON.stringify(insB.body));
    assert.equal(insA.body.inscripcion._id, insB.body.inscripcion._id);
    assert.equal(await Inscripcion.countDocuments({ idempotencyScope: inscripcionScope }), 1);
    const cargosAntes = await Pago.countDocuments({ idAlumno: alumno.idAlumno, grupoId: grupo.IdGrupo });
    assert.ok(cargosAntes > 0);
    const insConflict = await send("/inscripciones", inscripcionKey, { ...inscripcionPayload, montoMensualidad: 1600 });
    assert.equal(insConflict.response.status, 409);
    assert.equal(insConflict.body.code, "IDEMPOTENCY_KEY_REUSED");
    assert.equal(await Inscripcion.countDocuments({ idempotencyScope: inscripcionScope }), 1);
    assert.equal(await Pago.countDocuments({ idAlumno: alumno.idAlumno, grupoId: grupo.IdGrupo }), cargosAntes);
  } finally {
    const alumnos = await Alumno.find({ idempotencyScope: idAlumnoScope }).select("idAlumno").lean();
    const grupos = await Grupo.find({ idempotencyScope: grupoScope }).select("IdGrupo").lean();
    const idsAlumnos = alumnos.map(x => x.idAlumno);
    const idsGrupos = grupos.map(x => x.IdGrupo);
    await Promise.all([
      Pago.deleteMany({ idAlumno: { $in: idsAlumnos } }),
      Inscripcion.deleteMany({ idAlumno: { $in: idsAlumnos } }),
      Alumno.deleteMany({ idAlumno: { $in: idsAlumnos } }),
      Grupo.deleteMany({ IdGrupo: { $in: idsGrupos } }),
    ]);
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }
});
