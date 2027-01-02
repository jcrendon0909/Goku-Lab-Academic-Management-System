import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import gastosRoutes from "./gastos.js";
import Gasto from "../models/Gasto.js";
const mongoUri = process.env.MONGODB_TEST_URI;
test("gastos: replay concurrente y conflicto de payload", { skip: !mongoUri }, async () => {
  await mongoose.connect(mongoUri); await Gasto.createIndexes();
  const app = express(); app.use(express.json()); app.use((req, _res, next) => { req.user = { rol: "admin", usuario: "test-expenses" }; next(); }); app.use("/gastos", gastosRoutes);
  const server = app.listen(0); await once(server, "listening"); const url = `http://127.0.0.1:${server.address().port}/gastos`;
  const payload = { categoria: "Insumos", concepto: "Compra de prueba integración", monto: 123.45, fecha: "2027-01-15", comprobante: "TEST-001", observaciones: "Prueba automatizada" };
  const send = async (key, data = payload) => { const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": key }, body: JSON.stringify(data) }); return { response, body: await response.json() }; };
  try {
    await Gasto.deleteMany({ creadoPor: "test-expenses" }); const key = randomUUID();
    const [first, retry] = await Promise.all([send(key), send(key)]);
    assert.ok([200, 201].includes(first.response.status), JSON.stringify(first.body)); assert.ok([200, 201].includes(retry.response.status), JSON.stringify(retry.body));
    assert.equal(first.body.gasto?._id, retry.body.gasto?._id); assert.equal(await Gasto.countDocuments({ creadoPor: "test-expenses" }), 1);
    const conflict = await send(key, { ...payload, monto: 999 }); assert.equal(conflict.response.status, 409); assert.equal(conflict.body.code, "IDEMPOTENCY_KEY_REUSED");
    assert.equal(await Gasto.countDocuments({ creadoPor: "test-expenses" }), 1);
    const distinct = await send(randomUUID(), { ...payload, concepto: "Otro gasto legítimo" }); assert.equal(distinct.response.status, 201); assert.equal(await Gasto.countDocuments({ creadoPor: "test-expenses" }), 2);
  } finally { await Gasto.deleteMany({ creadoPor: "test-expenses" }); await new Promise(resolve => server.close(resolve)); await mongoose.disconnect(); }
});