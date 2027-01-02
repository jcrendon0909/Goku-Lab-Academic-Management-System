import mongoose from "mongoose";
import Abono from "../models/Abono.js";
import PagoExperience from "../models/PagoExperience.js";
import PagoProfesor from "../models/PagoProfesor.js";
import Gasto from "../models/Gasto.js";
import Reagendacion from "../models/Reagendacion.js";
import Alumno from "../models/Alumno.js";
import Grupo from "../models/Grupo.js";
import Inscripcion from "../models/Inscripcion.js";
import InscripcionVerano from "../models/InscripcionVerano.js";
import CursoVerano from "../models/CursoVerano.js";
import AsignacionProfesorVerano from "../models/AsignacionProfesorVerano.js";
import Profesor from "../models/Profesor.js";
import Curso from "../models/Curso.js";
import Usuario from "../models/Usuario.js";

export const connectDB = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI, {
      dbName: "gestion_academica",
      family: 4
    });

    console.log("MongoDB conectado correctamente");
    console.log("Base usada:", mongoose.connection.name);

    // Crear explícitamente el índice único de idempotencia antes de aceptar escrituras.
    // Es sparse para no afectar los abonos históricos que no tienen estas claves.
    await Abono.collection.createIndex(
      { idempotencyScope: 1, idempotencyKey: 1 },
      { unique: true, sparse: true, name: "uniq_abono_idempotency_scope_key" }
    );
    console.log("Índice de idempotencia de abonos verificado.");

    // El libro Experiences necesita la misma garantía de replay seguro.
    await PagoExperience.collection.createIndex(
      { idempotencyScope: 1, idempotencyKey: 1 },
      { unique: true, sparse: true, name: "uniq_pagoexperience_idempotency_scope_key" }
    );
    console.log("Índice de idempotencia de pagos Experiences verificado.");

    // Índice único para evitar que reintentos de nómina creen pagos duplicados.
    await PagoProfesor.collection.createIndex(
      { idempotencyScope: 1, idempotencyKey: 1 },
      { unique: true, sparse: true, name: "uniq_pagoprofesor_idempotency_scope_key" }
    );
    console.log("Índice de idempotencia de pagos a profesores verificado.");
    await Gasto.collection.createIndex({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: "uniq_gasto_idempotency_scope_key" });
    console.log("Índice de idempotencia de gastos verificado.");
    await Reagendacion.collection.createIndex({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: "uniq_reagendacion_idempotency_scope_key" });
    console.log("Índice de idempotencia de reagendaciones verificado.");
    await Alumno.collection.createIndex({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: "uniq_alumno_idempotency_scope_key" });
    console.log("Índice de idempotencia de alumnos verificado.");
    await Grupo.collection.createIndex({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: "uniq_grupo_idempotency_scope_key" });
    console.log("Índice de idempotencia de grupos verificado.");
    await Inscripcion.collection.createIndex({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: "uniq_inscripcion_idempotency_scope_key" });
    console.log("Índice de idempotencia de inscripciones verificado.");
    await InscripcionVerano.collection.createIndex({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: "uniq_inscripcionverano_idempotency_scope_key" });
    console.log("Índice de idempotencia de inscripciones de verano verificado.");
    await CursoVerano.collection.createIndex({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: "uniq_cursoverano_idempotency_scope_key" });
    console.log("Índice de idempotencia de cursos de verano verificado.");
    await AsignacionProfesorVerano.collection.createIndex({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: "uniq_asignacionverano_idempotency_scope_key" });
    console.log("Índice de idempotencia de asignaciones de verano verificado.");
    await Profesor.collection.createIndex({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: "uniq_profesor_idempotency_scope_key" });
    console.log("Índice de idempotencia de profesores verificado.");
    await Curso.collection.createIndex({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: "uniq_curso_idempotency_scope_key" });
    console.log("Índice de idempotencia de cursos regulares verificado.");
    await Usuario.collection.createIndex({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true, sparse: true, name: "uniq_usuario_idempotency_scope_key" });
    console.log("Índice de idempotencia de usuarios verificado.");
    
  } catch (error) {
    console.error("Error al conectar MongoDB:", error.message);
    process.exit(1);
  }
}; 