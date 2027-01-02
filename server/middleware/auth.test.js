import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import Usuario from "../models/Usuario.js";
import { verifyToken, requireRole } from "./auth.js";

const SECRET = "test-only-gokulab-jwt-secret";
const previousSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = SECRET;

function mockResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test("verifyToken rechaza solicitudes sin Bearer token", async () => {
  const req = { headers: {} };
  const res = mockResponse();
  let nextCalled = false;

  await verifyToken(req, res, () => { nextCalled = true; });

  assert.equal(res.statusCode, 401);
  assert.equal(nextCalled, false);
});

test("verifyToken rechaza tokens inválidos", async () => {
  const req = { headers: { authorization: "Bearer token-invalido" } };
  const res = mockResponse();
  let nextCalled = false;

  await verifyToken(req, res, () => { nextCalled = true; });

  assert.equal(res.statusCode, 401);
  assert.equal(nextCalled, false);
});

test("verifyToken valida el JWT y carga el rol vigente desde la cuenta", async () => {
  const originalFindById = Usuario.findById;
  Usuario.findById = () => ({
    select: async () => ({ rol: "admin", activo: true }),
  });

  try {
    const token = jwt.sign({ id: "usuario-test", rol: "profesor", usuario: "admin-test" }, SECRET);
    const req = { headers: { authorization: "Bearer " + token } };
    const res = mockResponse();
    let nextCalled = false;

    await verifyToken(req, res, () => { nextCalled = true; });

    assert.equal(nextCalled, true);
    assert.equal(req.user.rol, "admin");
    assert.equal(req.user.usuario, "admin-test");
  } finally {
    Usuario.findById = originalFindById;
  }
});

test("verifyToken revoca el acceso de cuentas inactivas", async () => {
  const originalFindById = Usuario.findById;
  Usuario.findById = () => ({
    select: async () => ({ rol: "profesor", activo: false }),
  });

  try {
    const token = jwt.sign({ id: "usuario-test", rol: "profesor" }, SECRET);
    const req = { headers: { authorization: "Bearer " + token } };
    const res = mockResponse();
    let nextCalled = false;

    await verifyToken(req, res, () => { nextCalled = true; });

    assert.equal(res.statusCode, 401);
    assert.equal(nextCalled, false);
  } finally {
    Usuario.findById = originalFindById;
  }
});

test("requireRole permite el rol autorizado y rechaza otros roles", () => {
  const middleware = requireRole("admin");
  const permitido = mockResponse();
  let nextPermitido = false;

  middleware({ user: { rol: "ADMIN" } }, permitido, () => { nextPermitido = true; });
  assert.equal(nextPermitido, true);

  const denegado = mockResponse();
  let nextDenegado = false;
  middleware({ user: { rol: "profesor" } }, denegado, () => { nextDenegado = true; });
  assert.equal(denegado.statusCode, 403);
  assert.equal(nextDenegado, false);
});

test.after(() => {
  if (previousSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = previousSecret;
});
