import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { connectDB } from "./config/db.js";
import { verifyToken, requireRole } from "./middleware/auth.js";

console.log("🔍 [1] Iniciando servidor...");

// ============================================================
// IMPORTACIÓN DE RUTAS
// ============================================================
console.log("🔍 [2] Importando rutas...");

import authRoutes from "./routes/auth.js";
console.log("  ✅ authRoutes importado");

import alumnosRoutes from "./routes/alumnos.js";
console.log("  ✅ alumnosRoutes importado");

import profesoresRoutes from "./routes/profesores.js";
console.log("  ✅ profesoresRoutes importado");

import gruposRoutes from "./routes/grupos.js";
console.log("  ✅ gruposRoutes importado");

import cursosRoutes from "./routes/cursos.js";
console.log("  ✅ cursosRoutes importado");

import inscripcionesRoutes from "./routes/inscripciones.js";
console.log("  ✅ inscripcionesRoutes importado");

import pagosRoutes from "./routes/pagos.js";
console.log("  ✅ pagosRoutes importado");

import abonosRoutes from "./routes/abonos.js";
console.log("  ✅ abonosRoutes importado");

import reagendacionesRoutes from "./routes/reagendaciones.js";
console.log("  ✅ reagendacionesRoutes importado");

import calendarioRoutes from "./routes/calendario.js";
console.log("  ✅ calendarioRoutes importado");

import gastosRoutes from "./routes/gastos.js";
console.log("  ✅ gastosRoutes importado");

import reportesRoutes from "./routes/reportes.js";
console.log("  ✅ reportesRoutes importado");

import usuariosRoutes from "./routes/usuarios.js";
console.log("  ✅ usuariosRoutes importado");

console.log("  ✅ asistenciaRoutes importado");

import cursosVeranoRoutes from "./routes/cursosVerano.js";
console.log("  ✅ cursosVeranoRoutes importado");

import adminRoutes from "./routes/admin.js";
console.log("  ✅ adminRoutes importado");
import asistenciaRoutes from './routes/asistencia.js';

// ✅ NUEVO: Importar rutas de pagos a profesores
import pagosProfesoresRoutes from "./routes/pagosProfesores.js";
console.log("  ✅ pagosProfesoresRoutes importado");

// ============================================================
// WHATSAPP Y CRON (opcional)
// ============================================================
console.log("🔍 [3] Importando WhatsApp y Cron...");
import cron from "node-cron";
import { initWhatsApp, sendWhatsAppMessage, isWhatsAppReady } from "./utils/whatsapp.js";
import Pago from "./models/Pago.js";
import Abono from "./models/Abono.js";
import Alumno from "./models/Alumno.js";
import { parseFechaCalendario, rangoDiaCalendario, fechaHoyCalendarioMexico } from "./utils/fechasCalendario.js";
import { calcularAbonadoPorPago } from "./utils/calcularAbonadoPorPago.js";
console.log("  ✅ WhatsApp y Cron importados");

// ============================================================
// CONFIGURACIÓN DE ENTORNO
// ============================================================
console.log("🔍 [4] Configurando dotenv...");
dotenv.config();
console.log("  ✅ dotenv configurado");

// ============================================================
// CREAR APP EXPRESS
// ============================================================
console.log("🔍 [5] Creando app Express...");
const app = express();
const PORT = process.env.PORT || 4000;
console.log(`  ✅ App creada. Puerto: ${PORT}`);

// ============================================================
// MIDDLEWARES
// ============================================================
console.log("🔍 [6] Configurando middlewares...");
app.use(cors());
console.log("  ✅ CORS configurado");

// ✅ MIDDLEWARE UTF-8 (asegura caracteres especiales)
app.use((req, res, next) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  next();
});
console.log("  ✅ UTF-8 configurado");

app.use(express.json());
console.log("  ✅ JSON parser configurado");
app.use(express.urlencoded({ extended: true }));
console.log("  ✅ URL-encoded parser configurado");

// ============================================================
// CONEXIÓN A MONGODB
// ============================================================
console.log("🔍 [7] Conectando a MongoDB...");
const databaseReady = connectDB();
console.log("  ✅ Conexión a MongoDB iniciada (esperando callback)");

// ============================================================
// MONTAR RUTAS
// ============================================================
console.log("🔍 [8] Montando rutas...");
app.use("/auth", authRoutes);
console.log("  ✅ /auth montada");

// Health check público; el resto de la API exige JWT válido.
app.get("/", (req, res) => {
  res.send("API de Goku Lab funcionando");
});

app.use(verifyToken);
console.log("  🔐 Verificación JWT aplicada a la API");

app.use("/alumnos", alumnosRoutes);
console.log("  ✅ /alumnos montada");

app.use("/profesores", profesoresRoutes);
console.log("  ✅ /profesores montada");

app.use("/grupos", gruposRoutes);
console.log("  ✅ /grupos montada");

app.use("/cursos", cursosRoutes);
console.log("  ✅ /cursos montada");

app.use("/inscripciones", inscripcionesRoutes);
console.log("  ✅ /inscripciones montada");

app.use("/pagos", pagosRoutes);
console.log("  ✅ /pagos montada");

app.use("/abonos", abonosRoutes);
console.log("  ✅ /abonos montada");

app.use("/reagendaciones", reagendacionesRoutes);
console.log("  ✅ /reagendaciones montada");

app.use("/calendario", calendarioRoutes);
console.log("  ✅ /calendario montada");

app.use("/gastos", gastosRoutes);
console.log("  ✅ /gastos montada");

app.use("/reportes", reportesRoutes);
console.log("  ✅ /reportes montada");

app.use("/usuarios", usuariosRoutes);
console.log("  ✅ /usuarios montada");

app.use("/asistencia", asistenciaRoutes);
console.log("  ✅ /asistencia montada");

app.use("/cursos-verano", cursosVeranoRoutes);
console.log("  ✅ /cursos-verano montada");

app.use("/admin", adminRoutes);
console.log("  ✅ /admin montada");

// ✅ NUEVO: Montar rutas de pagos a profesores
app.use("/pagos-profesores", pagosProfesoresRoutes);
console.log("  ✅ /pagos-profesores montada");

// ============================================================
// RUTAS ADICIONALES
// ============================================================
console.log("🔍 [9] Configurando rutas adicionales...");
console.log("  ✅ / configurada antes de proteger la API");

app.get("/test-whatsapp", requireRole("admin"), async (req, res) => {
  try {
    const result = await Promise.race([
      (async () => {
        let intentos = 0;
        while (!isWhatsAppReady() && intentos < 20) {
          await new Promise((r) => setTimeout(r, 500));
          intentos++;
        }
        if (!isWhatsAppReady()) {
          throw new Error("WhatsApp no está listo después de 10 segundos.");
        }
        await sendWhatsAppMessage("525555052424", "Hola, esto es una prueba desde Goku Lab.");
        return { ok: true, mensaje: "Mensaje enviado" };
      })(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Timeout: la operación tardó más de 15 segundos")), 15000)
      ),
    ]);
    res.json(result);
  } catch (error) {
    console.error("❌ Error en /test-whatsapp:", error.message);
    if (error.message.includes("no está listo") || error.message.includes("Timeout")) {
      return res.status(503).json({ error: error.message });
    }
    res.status(500).json({ error: error.message });
  }
});
console.log("  ✅ /test-whatsapp configurada");

// ============================================================
// MANEJO DE ERRORES GLOBAL
// ============================================================
console.log("🔍 [10] Configurando middleware de errores...");
app.use((err, req, res, next) => {
  console.error("❌ Error global:", err.stack);
  res.status(500).json({ error: "Error interno del servidor" });
});
console.log("  ✅ Middleware de errores configurado");

// ============================================================
// INICIALIZAR WHATSAPP (ASÍNCRONO)
// ============================================================
console.log("🔍 [11] Iniciando WhatsApp (asíncrono)...");
const startWhatsApp = async () => {
  console.log("⏳ Iniciando cliente de WhatsApp...");
  try {
    await initWhatsApp();
    console.log("✅ WhatsApp Business listo para usar.");
  } catch (error) {
    console.error("❌ No se pudo iniciar WhatsApp:", error.message);
  }
};

// ============================================================
// CRON JOB (RECORDATORIOS)
// ============================================================
console.log("🔍 [12] Configurando Cron job...");
cron.schedule("0 8 * * *", async () => {
  console.log("⏰ Ejecutando recordatorios de pago por WhatsApp...");
  if (!isWhatsAppReady()) {
    console.warn("⚠️ WhatsApp no está listo. Reintentando conectar...");
    try {
      await initWhatsApp();
    } catch (e) {
      console.error("❌ No se pudo reconectar WhatsApp.");
      return;
    }
  }
  try {
    const hoy = parseFechaCalendario(fechaHoyCalendarioMexico());
    const rangoHoy = rangoDiaCalendario(hoy);
    const pagosPendientes = await Pago.find({
      // Cada documento de pago guarda su fecha civil de vencimiento en fechaInicioPago.
      // Esto también contempla meses cortos cuando diaPago configurado es 29, 30 o 31.
      fechaInicioPago: { $gte: rangoHoy.inicio, $lt: rangoHoy.fin },
      activo: { $ne: false },
      estatus: { $in: ["Pendiente", "Parcial"] },
    }).lean();

    const idsAlumnos = [...new Set(pagosPendientes.map((pago) => pago.idAlumno).filter(Boolean))];
    const alumnos = await Alumno.find({ idAlumno: { $in: idsAlumnos } })
      .select("idAlumno nombreAlumno telefono")
      .lean();
    const alumnosPorId = new Map(alumnos.map((alumno) => [alumno.idAlumno, alumno]));

    const idsPagos = pagosPendientes.map((pago) => pago.pagoId);
    const abonosActivos = idsPagos.length
      ? await Abono.find({
          activo: { $ne: false },
          $or: [
            { pagoId: { $in: idsPagos } },
            { "aplicaciones.pagoId": { $in: idsPagos } },
          ],
        })
          .select("pagoId montoAbono esquemaAplicacion aplicaciones activo")
          .lean()
      : [];
    // Los abonos nuevos pueden cubrir cargos posteriores al pago de origen.
    // El recordatorio debe calcular el saldo con las aplicaciones reales, no
    // asignar todo el efectivo al pagoId ancla.
    const abonadoPorPago = calcularAbonadoPorPago(abonosActivos);

    console.log("📋 Encontrados " + pagosPendientes.length + " cargos pendientes o parciales para hoy.");
    for (const pago of pagosPendientes) {
      const alumno = alumnosPorId.get(pago.idAlumno);
      const montoConDescuento =
        (Number(pago.montoPago) || 0) *
        (1 - Math.min(Math.max(Number(pago.descuentoAplicado) || 0, 0), 100) / 100);
      const saldoPendiente = Math.max(
        montoConDescuento - (abonadoPorPago.get(pago.pagoId) || 0),
        0
      );

      if (saldoPendiente < 0.01) continue;
      if (alumno?.telefono) {
        const fechaVencimiento = new Intl.DateTimeFormat("es-MX", {
          timeZone: "UTC",
          day: "numeric",
          month: "long",
          year: "numeric",
        }).format(new Date(pago.fechaInicioPago));
        const mensaje =
          "Hola " + (alumno.nombreAlumno || pago.nombreAlumno || "estudiante") + ",\n" +
          "Te recordamos que tienes un saldo pendiente de $" + saldoPendiente.toFixed(2) + " correspondiente a tu pago mensual.\n" +
          "Fecha de vencimiento: " + fechaVencimiento + ".\n" +
          "Realiza tu pago a través de los medios disponibles en GōkuLab.\n" +
          "¡Gracias por confiar en nosotros!\n- GōkuLab";
        try {
          await sendWhatsAppMessage(alumno.telefono, mensaje);
          console.log("📩 Recordatorio enviado a " + alumno.nombreAlumno + " (" + alumno.telefono + ")");
        } catch (error) {
          console.error("❌ Falló envío a " + alumno.nombreAlumno + ":", error.message);
        }
      } else {
        console.warn("⚠️ Alumno sin teléfono para el cargo " + pago.pagoId);
      }
    }
    console.log("✅ Proceso de recordatorios finalizado.");
  } catch (error) {
    console.error("❌ Error en cron de recordatorios:", error);
  }
}, { timezone: "America/Mexico_City" });
console.log("⏰ Cron job de recordatorios programado para las 8:00 AM, hora de Ciudad de México.");

// ============================================================
// INICIAR SERVIDOR
// ============================================================
console.log("🔍 [13] Iniciando servidor HTTP...");
databaseReady.then(() => {
  app.listen(PORT, () => {
    console.log(`🚀 Servidor corriendo en http://localhost:${PORT}`);
  });
}).catch((error) => {
  console.error("❌ No se inició HTTP porque MongoDB/índice no quedó listo:", error);
  process.exit(1);
});
console.log("🔍 [14] Servidor HTTP pendiente de conexión e índice de MongoDB.");
// ============================================================
// SINCRONIZACIÓN DE PAGOS (EJECUCIÓN PERIÓDICA)
// ============================================================
import { sincronizarPagosDesdeInscripciones } from './routes/pagos.js';

// Función para ejecutar sincronización con manejo de errores
const ejecutarSincronizacion = async () => {
    try {
        console.log('🔄 [SYNC] Iniciando sincronización de pagos...');
        await sincronizarPagosDesdeInscripciones();
        console.log('✅ [SYNC] Sincronización completada.');
    } catch (error) {
        console.error('❌ [SYNC] Error en sincronización:', error.message);
    }
};

// Ejecutar sincronización 5 segundos después de iniciar el servidor
setTimeout(ejecutarSincronizacion, 5000);

// Reconciliar cargos una vez al día; los cambios de inscripción también disparan sincronización inmediata.
cron.schedule("5 0 * * *", ejecutarSincronizacion, {
  timezone: "America/Mexico_City",
});

console.log("⏰ [SYNC] Sincronización diaria programada a las 00:05, hora de Ciudad de México.");