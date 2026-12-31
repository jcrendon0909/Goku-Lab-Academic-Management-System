import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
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

test("verifyToken rechaza solicitudes sin Bearer token", () => {
  const req = { headers: {} };
  const res = mockResponse();
  let nextCalled = false;

  verifyToken(req, res, () => { nextCalled = true; });

  assert.equal(res.statusCode, 401);
  assert.equal(nextCalled, false);
});

test("verifyToken rechaza tokens inválidos", () => {
  const req = { headers: { authorization: "Bearer token-invalido" } };
  const res = mockResponse();
  let nextCalled = false;

  verifyToken(req, res, () => { nextCalled = true; });

  assert.equal(res.statusCode, 401);
  assert.equal(nextCalled, false);
});

test("verifyToken valida y adjunta el usuario al request", () => {
  const token = jwt.sign({ id: "usuario-test", rol: "admin", usuario: "admin-test" }, SECRET);
  const req = { headers: { authorization: "Bearer " + token } };
  const res = mockResponse();
  let nextCalled = false;

  verifyToken(req, res, () => { nextCalled = true; });

  assert.equal(nextCalled, true);
  assert.equal(req.user.rol, "admin");
  assert.equal(req.user.usuario, "admin-test");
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
