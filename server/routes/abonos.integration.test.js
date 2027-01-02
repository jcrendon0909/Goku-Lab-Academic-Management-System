import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import abonosRoutes from "./abonos.js";
import pagosRoutes from "./pagos.js";
import Pago from "../models/Pago.js";
import Abono from "../models/Abono.js";
import Inscripcion from "../models/Inscripcion.js";
import Counter from "../models/Counter.js";
import cache from "../utils/cache.js";

const mongoUri = process.env.MONGODB_TEST_URI;

test("flujo real de anticipos: distribución, descuento, edición, anulación y periodos futuros", {
  skip: !mongoUri,
}, async () => {
  await mongoose.connect(mongoUri);
  await Abono.createIndexes();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { rol: "admin", usuario: "test-integracion" };
    next();
  });
  app.use("/abonos", abonosRoutes);
  app.use("/pagos", pagosRoutes);

  const server = app.listen(0);
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}/abonos`;

  const limpiar = async () => {
    await Promise.all([
      Pago.deleteMany({}),
      Abono.deleteMany({}),
      Inscripcion.deleteMany({}),
      Counter.deleteMany({}),
    ]);
  };

  const preparar = async (sufijo, fechaFin = "2028-01-15") => {
    const idAlumno = `TEST-ALU-${sufijo}`;
    const grupoId = `TEST-GRU-${sufijo}`;
    const pagoId = `${idAlumno}-${grupoId}-2027-01`;
    const fechaInicioPago = new Date("2027-01-15T00:00:00.000Z");
    await Inscripcion.create({
      idAlumno,
      nombreAlumno: "Alumno de integración",
      grupoId,
      montoMensualidad: 1500,
      diaPago: 15,
      fechaInicioPago,
      fechaFin: fechaFin ? new Date(`${fechaFin}T00:00:00.000Z`) : null,
      estatus: "Activa",
    });
    await Pago.create({
      pagoId,
      idAlumno,
      grupoId,
      nombreAlumno: "Alumno de integración",
      nombreCurso: "Curso de prueba",
      diaPago: 15,
      montoPago: 1500,
      fechaInicioPago,
      activo: true,
      estatus: "Pendiente",
      fechaPago: null,
      descuentoAplicado: 0,
      tipoPago: "normal",
    });
    return { idAlumno, grupoId, pagoId };
  };

  const postAbono = async (fixture, payload, idempotencyKey = randomUUID()) => {
    const response = await fetch(baseUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        ...fixture,
        nombreAlumno: "Alumno de integración",
        metodoAbono: "Efectivo",
        fechaAbono: "2027-01-15",
        ...payload,
      }),
    });
    const body = await response.json();
    assert.ok([200, 201].includes(response.status), JSON.stringify(body));
    return body;
  };

  try {
    await limpiar();

    // Dos solicitudes simultáneas con la misma clave producen un solo movimiento.
    const idempotente = await preparar("IDEM");
    const claveIdempotente = randomUUID();
    const [primerIntento, reintento] = await Promise.all([
      postAbono(idempotente, { montoAbono: 1500 }, claveIdempotente),
      postAbono(idempotente, { montoAbono: 1500 }, claveIdempotente),
    ]);
    assert.equal(primerIntento.abono.abonoId, reintento.abono.abonoId);
    assert.equal(await Abono.countDocuments({ idAlumno: idempotente.idAlumno }), 1);
    assert.ok(primerIntento.replayed || reintento.replayed,
      "una de las solicitudes concurrentes debe recuperar el movimiento existente");

    const conflicto = await fetch(baseUrl, {
      method: "POST",
      headers: { "content-type": "application/json", "Idempotency-Key": claveIdempotente },
      body: JSON.stringify({
        ...idempotente,
        nombreAlumno: "Alumno de integración",
        metodoAbono: "Efectivo",
        fechaAbono: "2027-01-15",
        montoAbono: 1000,
      }),
    });
    assert.equal(conflicto.status, 409, await conflicto.text());
    assert.equal(await Abono.countDocuments({ idAlumno: idempotente.idAlumno }), 1);

    // Dos sesiones independientes con claves distintas detectan el mismo movimiento reciente.
    const dosSesiones = await preparar("SESIONES");
    const claveSesionA = randomUUID();
    const claveSesionB = randomUUID();
    const enviarDesdeSesion = (clave) => fetch(baseUrl, {
      method: "POST",
      headers: { "content-type": "application/json", "Idempotency-Key": clave },
      body: JSON.stringify({
        ...dosSesiones,
        nombreAlumno: "Alumno de integración",
        metodoAbono: "Efectivo",
        fechaAbono: "2027-01-15",
        montoAbono: 500,
      }),
    });
    const [respuestaSesionA, respuestaSesionB] = await Promise.all([
      enviarDesdeSesion(claveSesionA),
      enviarDesdeSesion(claveSesionB),
    ]);
    const statusSesionA = respuestaSesionA.status;
    const statusSesionB = respuestaSesionB.status;
    const cuerpoSesionA = await respuestaSesionA.json();
    const cuerpoSesionB = await respuestaSesionB.json();
    assert.deepEqual([statusSesionA, statusSesionB].sort(), [201, 409]);
    const claveBloqueada = statusSesionA === 409 ? claveSesionA : claveSesionB;
    const cuerpoBloqueado = statusSesionA === 409 ? cuerpoSesionA : cuerpoSesionB;
    assert.equal(cuerpoBloqueado.code, "POSSIBLE_DUPLICATE");
    assert.equal(await Abono.countDocuments({ idAlumno: dosSesiones.idAlumno }), 1);

    // La segunda captura legítima puede continuar tras confirmación administrativa explícita.
    const confirmado = await fetch(baseUrl, {
      method: "POST",
      headers: { "content-type": "application/json", "Idempotency-Key": claveBloqueada },
      body: JSON.stringify({
        ...dosSesiones,
        nombreAlumno: "Alumno de integración",
        metodoAbono: "Efectivo",
        fechaAbono: "2027-01-15",
        montoAbono: 500,
        confirmarPosibleDuplicado: true,
      }),
    });
    assert.equal(confirmado.status, 201, await confirmado.text());
    assert.equal(await Abono.countDocuments({ idAlumno: dosSesiones.idAlumno }), 2);

    // Compatibilidad temporal: clientes antiguos sin cabecera siguen registrando;
    // la detección de movimientos similares sigue activa para protegerlos.
    const clienteAnterior = await preparar("SINCLAVE");
    const respuestaClienteAnterior = await fetch(baseUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...clienteAnterior,
        nombreAlumno: "Alumno de integración",
        metodoAbono: "Efectivo",
        fechaAbono: "2027-01-15",
        montoAbono: 200,
      }),
    });
    assert.equal(respuestaClienteAnterior.status, 201, await respuestaClienteAnterior.text());
    const abonoClienteAnterior = await Abono.findOne({ idAlumno: clienteAnterior.idAlumno });
    assert.equal(abonoClienteAnterior.idempotencyKey, undefined);

    // El crédito sobrante se aplica después a una mensualidad nueva sin crear otro ingreso.
    const credito = await preparar("CREDITO", "2027-01-15");
    const abonoConCredito = await postAbono(credito, { montoAbono: 3000 });
    assert.equal(abonoConCredito.aplicaciones.length, 1);
    assert.equal(abonoConCredito.saldoNoAplicado, 1500);
    await Inscripcion.updateOne(
      { idAlumno: credito.idAlumno, grupoId: credito.grupoId },
      { $set: { fechaFin: new Date("2027-02-15T00:00:00.000Z") } }
    );
    cache.flushAll();
    const cobranzaAntesCredito = await (await fetch(
      `http://127.0.0.1:${server.address().port}/pagos/lista-completa?mes=1&anio=2027&vista=registro`
    )).json();
    const ingresoAntesCredito = cobranzaAntesCredito.totales.totalRecolectado;

    const claveAplicarCredito = randomUUID();
    const aplicarCredito = async () => fetch(
      `${baseUrl}/${abonoConCredito.abono.abonoId}/aplicar-saldo`,
      { method: "POST", headers: { "Idempotency-Key": claveAplicarCredito } }
    );
    const primeraAplicacion = await aplicarCredito();
    assert.equal(primeraAplicacion.status, 200);
    const primeraAplicacionBody = await primeraAplicacion.json();
    assert.equal(primeraAplicacionBody.replayed, false);
    assert.equal(primeraAplicacionBody.montoAplicado, 1500);
    const reintentoAplicacion = await aplicarCredito();
    assert.equal(reintentoAplicacion.status, 200);
    const reintentoAplicacionBody = await reintentoAplicacion.json();
    assert.equal(reintentoAplicacionBody.replayed, true);
    assert.equal(reintentoAplicacionBody.montoAplicado, 1500);
    const creditoPersistido = await Abono.findOne({ abonoId: abonoConCredito.abono.abonoId });
    assert.equal(creditoPersistido.montoAbono, 3000);
    assert.equal(creditoPersistido.saldoNoAplicado, 0);
    assert.equal(creditoPersistido.aplicaciones.length, 2);
    assert.equal(await Abono.countDocuments({ idAlumno: credito.idAlumno }), 1);
    const periodosCredito = await Pago.find({ idAlumno: credito.idAlumno }).sort({ fechaInicioPago: 1 });
    assert.deepEqual(periodosCredito.map(periodo => periodo.estatus), ["Pagado", "Pagado"]);
    cache.flushAll();
    const cobranzaDespuesCredito = await (await fetch(
      `http://127.0.0.1:${server.address().port}/pagos/lista-completa?mes=1&anio=2027&vista=registro`
    )).json();
    assert.equal(cobranzaDespuesCredito.totales.totalRecolectado, ingresoAntesCredito,
      "aplicar crédito existente no debe reconocer un segundo ingreso");

    // Un solo movimiento de $3,000 cubre enero y febrero, sin duplicar el ingreso.
    cache.flushAll();
    const ingresoAntesDosMeses = (await (await fetch(
      `http://127.0.0.1:${server.address().port}/pagos/lista-completa?mes=1&anio=2027&vista=registro`
    )).json()).totales.totalRecolectado;
    const dosMeses = await preparar("DOS");
    const cobroDosMeses = await postAbono(dosMeses, { montoAbono: 3000 });
    assert.equal(cobroDosMeses.aplicaciones.length, 2);
    assert.deepEqual(cobroDosMeses.aplicaciones.map(x => x.montoAplicado), [1500, 1500]);
    assert.equal(cobroDosMeses.saldoNoAplicado, 0);
    const cargosDosMeses = await Pago.find({ idAlumno: dosMeses.idAlumno }).sort({ fechaInicioPago: 1 });
    assert.equal(cargosDosMeses.length, 2);
    assert.deepEqual(cargosDosMeses.map(x => x.estatus), ["Pagado", "Pagado"]);
    const movimientoDosMeses = await Abono.find({ idAlumno: dosMeses.idAlumno });
    assert.equal(movimientoDosMeses.length, 1);
    assert.equal(movimientoDosMeses[0].montoAbono, 3000);

    // La cobranza reconoce el movimiento una sola vez en enero y no lo duplica en febrero.
    let consulta = await fetch(`http://127.0.0.1:${server.address().port}/pagos/lista-completa?mes=2&anio=2027&vista=registro`);
    assert.equal(consulta.status, 200);
    let consultaFebrero = await consulta.json();
    const alumnoFebrero = consultaFebrero.data.find(x => x.idAlumno === dosMeses.idAlumno);
    assert.ok(alumnoFebrero, "El alumno con mensualidades cubiertas debe aparecer en el registro");
    const periodoFebrero = alumnoFebrero.periodosMensuales.find(x => x.pagoId.endsWith("-2027-02"));
    assert.equal(periodoFebrero.status, "Pagado");
    assert.equal(periodoFebrero.saldo, 0);
    assert.equal(periodoFebrero.abonosAplicados.length, 1,
      "el abono debe aparecer en el detalle del periodo que cubre");
    assert.equal(alumnoFebrero.movimientosAbono.length, 1,
      "el movimiento recibido debe aparecer una sola vez en el historial");
    assert.equal(consultaFebrero.totales.totalRecolectado, 0);

    consulta = await fetch(`http://127.0.0.1:${server.address().port}/pagos/lista-completa?mes=1&anio=2027&vista=registro`);
    assert.equal(consulta.status, 200);
    const consultaEnero = await consulta.json();
    assert.equal(consultaEnero.totales.totalRecolectado, ingresoAntesDosMeses + 3000);

    // El 10% se aplica a cada mensualidad: $2,700 cubren dos cargos netos de $1,350.
    const descuento = await preparar("DESC");
    const cobroConDescuento = await postAbono(descuento, {
      montoAbono: 2700,
      esDescuento: true,
      descuentoPorcentaje: 10,
    });
    assert.equal(cobroConDescuento.aplicaciones.length, 2);
    assert.deepEqual(cobroConDescuento.aplicaciones.map(x => x.montoAplicado), [1350, 1350]);
    const cargosConDescuento = await Pago.find({ idAlumno: descuento.idAlumno }).sort({ fechaInicioPago: 1 });
    assert.deepEqual(cargosConDescuento.map(x => x.estatus), ["Pagado", "Pagado"]);
    assert.deepEqual(cargosConDescuento.map(x => x.descuentoAplicado), [10, 10]);

    const abonoDescuentoId = cobroConDescuento.abono.abonoId;
    const editarDescuento = await fetch(`${baseUrl}/${abonoDescuentoId}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ esDescuento: false, descuentoPorcentaje: 0 }),
    });
    assert.equal(editarDescuento.status, 200, await editarDescuento.text());
    const cargosSinDescuento = await Pago.find({ idAlumno: descuento.idAlumno }).sort({ fechaInicioPago: 1 });
    assert.deepEqual(cargosSinDescuento.map(x => x.descuentoAplicado), [0, 0]);
    assert.deepEqual(cargosSinDescuento.map(x => x.estatus), ["Pagado", "Parcial"]);
    const abonoSinDescuento = await Abono.findOne({ abonoId: abonoDescuentoId });
    assert.deepEqual(abonoSinDescuento.aplicaciones.map(x => x.montoAplicado), [1500, 1200]);

    // Editar redistribuye el mismo movimiento; anularlo revierte todos los periodos cubiertos.
    const edicion = await preparar("EDIT");
    const cobroEditable = await postAbono(edicion, { montoAbono: 3000 });
    const abonoId = cobroEditable.abono.abonoId;
    let response = await fetch(`${baseUrl}/${abonoId}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ montoAbono: 1000 }),
    });
    assert.equal(response.status, 200, await response.text());
    let cargosEditados = await Pago.find({ idAlumno: edicion.idAlumno }).sort({ fechaInicioPago: 1 });
    assert.deepEqual(
      cargosEditados.map(x => ({ pagoId: x.pagoId, estatus: x.estatus })),
      [
        { pagoId: edicion.pagoId, estatus: "Parcial" },
        { pagoId: edicion.pagoId.replace("2027-01", "2027-02"), estatus: "Pendiente" },
      ],
      JSON.stringify({ abono: await Abono.findOne({ abonoId }).lean(), cargos: cargosEditados.map(x => ({ pagoId: x.pagoId, estatus: x.estatus, fechaInicioPago: x.fechaInicioPago })) })
    );

    response = await fetch(`${baseUrl}/${abonoId}`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ motivo: "Prueba automatizada" }),
    });
    assert.equal(response.status, 200, await response.text());
    const cargosAnulados = await Pago.find({ idAlumno: edicion.idAlumno }).sort({ fechaInicioPago: 1 });
    assert.deepEqual(cargosAnulados.map(x => x.estatus), ["Pendiente", "Pendiente"]);
    const abonoAnulado = await Abono.findOne({ abonoId });
    assert.equal(abonoAnulado.activo, false);

    // Un registro histórico de $0 conserva el estado del cargo, pero nunca es ingreso efectivo.
    const urlRegistroCero = `http://127.0.0.1:${server.address().port}/pagos/lista-completa?mes=1&anio=2027&vista=registro`;
    cache.flushAll();
    const antesCeroResponse = await fetch(urlRegistroCero);
    assert.equal(antesCeroResponse.status, 200);
    const antesCero = await antesCeroResponse.json();
    const totalAntesCero = antesCero.totales.totalRecolectado;
    const sinIngreso = await preparar("CERO");
    const cargoCero = await Pago.findOne({ pagoId: sinIngreso.pagoId });
    cargoCero.estatus = "Pagado";
    cargoCero.fechaPago = new Date("2027-01-12T00:00:00.000Z");
    await cargoCero.save();
    await Abono.create({
      abonoId: "ABO-TEST-CERO",
      pagoId: sinIngreso.pagoId,
      idAlumno: sinIngreso.idAlumno,
      grupoId: sinIngreso.grupoId,
      nombreAlumno: "Alumno de integración",
      montoAbono: 0,
      metodoAbono: "Efectivo",
      fechaAbono: new Date("2027-01-12T00:00:00.000Z"),
      notas: "Abono de $0 (mes sin pago)",
      esDescuento: false,
    });
    cache.flushAll();
    const consultaCero = await fetch(urlRegistroCero);
    assert.equal(consultaCero.status, 200);
    const registroCero = await consultaCero.json();
    const alumnoCero = registroCero.data.find(x => x.idAlumno === sinIngreso.idAlumno);
    assert.ok(alumnoCero);
    assert.equal(alumnoCero.periodosMensuales[0].tieneAbonosRegistrados, true);
    assert.equal(registroCero.totales.totalRecolectado, totalAntesCero,
      "el movimiento de $0 no debe aumentar el efectivo cobrado");

    // Trece mensualidades: verifica que el flujo crea cargos más allá del horizonte de 12 meses.
    const futuro = await preparar("FUT", "2028-01-15");
    const cobroLargo = await postAbono(futuro, { montoAbono: 19500 });
    assert.equal(cobroLargo.aplicaciones.length, 13);
    assert.equal(cobroLargo.saldoNoAplicado, 0);
    const cargosFuturos = await Pago.find({ idAlumno: futuro.idAlumno });
    assert.equal(cargosFuturos.length, 13);
    assert.ok(cargosFuturos.every(x => x.estatus === "Pagado"));
  } finally {
    await limpiar();
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }
});
