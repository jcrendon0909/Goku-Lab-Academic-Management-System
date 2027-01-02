import test from "node:test";
import assert from "node:assert/strict";
import { registrarCambioProfesorGrupo } from "./asignacionesProfesor.js";

test("registra el profesor anterior y abre la nueva asignación con fecha efectiva", () => {
  const grupo = {
    idProfesor: "PRO001",
    nombreProfesor: "Profesor anterior",
    fechaCreacion: new Date("2026-01-01T00:00:00.000Z"),
    historialProfesores: [],
  };

  const result = registrarCambioProfesorGrupo(grupo, {
    idProfesor: "PRO002",
    nombreProfesor: "Profesor nuevo",
    fechaEfectiva: new Date("2026-06-01T00:00:00.000Z"),
    usuario: "admin1",
  });

  assert.equal(result.changed, true);
  assert.equal(grupo.idProfesor, "PRO002");
  assert.equal(grupo.historialProfesores.length, 2);
  assert.equal(grupo.historialProfesores[0].idProfesor, "PRO001");
  assert.equal(grupo.historialProfesores[0].fechaInicioInferida, true);
  assert.equal(grupo.historialProfesores[0].fechaFin.toISOString(), "2026-06-01T00:00:00.000Z");
  assert.equal(grupo.historialProfesores[1].idProfesor, "PRO002");
  assert.equal(grupo.historialProfesores[1].fechaInicioInferida, false);
  assert.equal(grupo.historialProfesores[1].fechaFin, null);
});

test("cierra la asignación vigente antes de abrir una tercera", () => {
  const grupo = {
    idProfesor: "PRO002",
    nombreProfesor: "Profesor dos",
    fechaCreacion: new Date("2026-01-01T00:00:00.000Z"),
    historialProfesores: [
      { idProfesor: "PRO001", nombreProfesor: "Uno", fechaInicio: new Date("2026-01-01T00:00:00.000Z"), fechaFin: new Date("2026-06-01T00:00:00.000Z") },
      { idProfesor: "PRO002", nombreProfesor: "Dos", fechaInicio: new Date("2026-06-01T00:00:00.000Z"), fechaFin: null },
    ],
  };

  registrarCambioProfesorGrupo(grupo, {
    idProfesor: "PRO003",
    nombreProfesor: "Profesor tres",
    fechaEfectiva: new Date("2026-09-01T00:00:00.000Z"),
  });

  assert.equal(grupo.historialProfesores.length, 3);
  assert.equal(grupo.historialProfesores[1].fechaFin.toISOString(), "2026-09-01T00:00:00.000Z");
  assert.equal(grupo.historialProfesores[2].idProfesor, "PRO003");
});

test("no crea historial si solo se actualiza el nombre del mismo profesor", () => {
  const grupo = { idProfesor: "PRO001", nombreProfesor: "Nombre anterior", historialProfesores: [] };
  const result = registrarCambioProfesorGrupo(grupo, {
    idProfesor: "PRO001",
    nombreProfesor: "Nombre actualizado",
    fechaEfectiva: new Date("2026-06-01T00:00:00.000Z"),
  });
  assert.equal(result.changed, false);
  assert.equal(grupo.nombreProfesor, "Nombre actualizado");
  assert.equal(grupo.historialProfesores.length, 0);
});

test("rechaza una fecha efectiva anterior al inicio de la asignación vigente", () => {
  const grupo = {
    idProfesor: "PRO002",
    nombreProfesor: "Dos",
    historialProfesores: [
      { idProfesor: "PRO002", fechaInicio: new Date("2026-06-01T00:00:00.000Z"), fechaFin: null },
    ],
  };
  assert.throws(() => registrarCambioProfesorGrupo(grupo, {
    idProfesor: "PRO003",
    nombreProfesor: "Tres",
    fechaEfectiva: new Date("2026-05-31T00:00:00.000Z"),
  }), /posterior al inicio/);
});

test("resuelve al profesor que estaba asignado en la fecha de la clase", async () => {
  const { obtenerAsignacionProfesorEnFecha } = await import("./asignacionesProfesor.js");
  const grupo = {
    idProfesor: "PRO002",
    nombreProfesor: "Profesor nuevo",
    historialProfesores: [
      { idProfesor: "PRO001", nombreProfesor: "Profesor anterior", fechaInicio: new Date("2026-01-01T00:00:00.000Z"), fechaFin: new Date("2026-06-01T00:00:00.000Z") },
      { idProfesor: "PRO002", nombreProfesor: "Profesor nuevo", fechaInicio: new Date("2026-06-01T00:00:00.000Z"), fechaFin: null },
    ],
  };

  assert.equal(
    obtenerAsignacionProfesorEnFecha(grupo, new Date("2026-05-31T00:00:00.000Z")).idProfesor,
    "PRO001"
  );
  assert.equal(
    obtenerAsignacionProfesorEnFecha(grupo, new Date("2026-06-01T00:00:00.000Z")).idProfesor,
    "PRO002"
  );
});

test("normaliza la fecha de creación con hora antes de registrar el cambio del mismo día", () => {
  const grupo = {
    idProfesor: "PRO001",
    nombreProfesor: "Uno",
    createdAt: new Date("2026-12-31T18:30:00.000Z"),
    historialProfesores: [],
  };
  registrarCambioProfesorGrupo(grupo, {
    idProfesor: "PRO002",
    nombreProfesor: "Dos",
    fechaEfectiva: new Date("2026-12-31T00:00:00.000Z"),
    fechaActual: new Date("2026-12-31T00:00:00.000Z"),
  });
  assert.equal(grupo.idProfesor, "PRO002");
});
