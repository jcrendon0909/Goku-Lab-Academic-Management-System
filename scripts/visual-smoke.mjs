import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import puppeteer from "puppeteer";

const baseUrl = process.env.VISUAL_SMOKE_URL || "http://127.0.0.1:4173";
const outputDir = process.env.VISUAL_SMOKE_OUTPUT || "artifacts/visual-smoke";
await mkdir(outputDir, { recursive: true });

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox"] });
try {
  for (const viewport of [
    { name: "desktop", width: 1440, height: 900 },
    { name: "mobile", width: 390, height: 844 },
  ]) {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    const response = await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
    assert.ok(response && response.status() < 400, `HTTP inválido en ${viewport.name}`);
    await page.waitForSelector('input[type="text"]', { timeout: 15000 });
    await page.waitForSelector('input[type="password"]', { timeout: 15000 });
    await page.waitForSelector('form button', { timeout: 15000 });
    const layout = await page.evaluate(() => ({
      title: document.title,
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      heading: document.querySelector("h1")?.textContent?.trim(),
      loginButton: [...document.querySelectorAll("form button")].some(button => button.type === "submit" && button.textContent?.includes("Iniciar sesión")),
    }));
    assert.ok(layout.heading?.includes("GōkuLab"), `No aparece la marca en ${viewport.name}`);
    assert.ok(layout.loginButton, `No aparece el botón de acceso en ${viewport.name}`);
    assert.ok(layout.scrollWidth <= layout.width + 1, `Desbordamiento horizontal en ${viewport.name}: ${JSON.stringify(layout)}`);
    assert.deepEqual(pageErrors, [], `Errores JavaScript en ${viewport.name}`);
    await page.screenshot({ path: `${outputDir}/login-${viewport.name}.png`, fullPage: true });

    // Autenticación sintética y API totalmente simulada: nunca contactar producción.
    await page.evaluate(() => {
      localStorage.setItem("token", "visual-smoke-token");
      localStorage.setItem("user", JSON.stringify({
        rol: "admin",
        usuario: "visual-smoke",
        nombreCompleto: "Administrador de prueba"
      }));
    });
    await page.setRequestInterception(true);
    page.on("request", request => {
      const url = new URL(request.url());
      if (url.hostname === "goku-lab-academic-management-system.onrender.com") {
        let payload = {};
        if (url.pathname.endsWith("/calendario")) payload = { clasesBase: [] };
        if (url.pathname.endsWith("/profesores")) {
          payload = [{ idProfesor: "PROF999", nombre: "Profesor Demo", estatus: "Activo", tipoPago: "por_hora", salarioPorHora: 150 }];
        }
        if (url.pathname.endsWith("/usuarios")) payload = [];
        if (url.pathname.endsWith("/reportes/pagos")) payload = { abonos: [], totales: [] };
        if (url.pathname.includes("/pagos/lista-completa")) {
          payload = { data: [], pagination: { pages: 0, total: 0 }, totales: { totalPorRecolectar: 0, totalRecolectado: 0 } };
        }
        const corsHeaders = {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
          "access-control-allow-headers": "Authorization, Content-Type",
        };
        if (request.method() === "OPTIONS") {
          request.respond({ status: 204, headers: corsHeaders, body: "" });
        } else {
          request.respond({
            status: 200,
            contentType: "application/json",
            headers: corsHeaders,
            body: JSON.stringify(payload)
          });
        }
      } else {
        request.continue();
      }
    });

    await page.goto(`${baseUrl}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("h1", { timeout: 15000 });
    await new Promise(resolve => setTimeout(resolve, 700));
    const dashboard = await page.evaluate(() => ({
      heading: document.querySelector("h1")?.textContent?.trim(),
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      sidebarDisplay: getComputedStyle(document.querySelector("aside")).display,
    }));
    assert.ok(dashboard.heading?.includes("Panel de Control"), `Dashboard no cargó: ${JSON.stringify(dashboard)}`);
    assert.ok(dashboard.scrollWidth <= dashboard.width + 1, `Dashboard desborda en ${viewport.name}`);
    if (viewport.width < 768) {
      assert.equal(dashboard.sidebarDisplay, "none", "El menú lateral debe iniciar cerrado en móvil");
      await page.click('button[aria-label="Abrir menú"]');
      await page.waitForFunction(() => getComputedStyle(document.querySelector("aside")).display !== "none");
      await page.screenshot({ path: `${outputDir}/dashboard-mobile-menu-open.png`, fullPage: true });
      await page.click('aside a[href="/dashboard"]');
      await page.waitForFunction(() => getComputedStyle(document.querySelector("aside")).display === "none");
    } else {
      assert.notEqual(dashboard.sidebarDisplay, "none", "El menú lateral debe permanecer visible en escritorio");
    }
    await page.screenshot({ path: `${outputDir}/dashboard-${viewport.name}.png`, fullPage: true });

    await Promise.all([
      page.waitForResponse(response => response.url().includes("/pagos/lista-completa") && response.status() === 200, { timeout: 15000 }),
      page.goto(`${baseUrl}/pagos`, { waitUntil: "domcontentloaded" })
    ]);
    await new Promise(resolve => setTimeout(resolve, 700));
    const pagos = await page.evaluate(() => ({
      hasNavigation: [...document.querySelectorAll("a")].some(a => a.textContent?.includes("Pagos Alumnos")),
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      text: document.body.innerText.slice(0, 1600),
    }));
    assert.ok(pagos.hasNavigation, `No aparece navegación de Pagos en ${viewport.name}`);
    assert.ok(pagos.scrollWidth <= pagos.width + 1, `Pagos desborda en ${viewport.name}`);
    assert.ok(!pagos.text.includes("Error al cargar pagos"), `Falló la carga simulada de Pagos en ${viewport.name}`);
    await page.screenshot({ path: `${outputDir}/pagos-${viewport.name}.png`, fullPage: true });

    await Promise.all([
      page.waitForResponse(response => response.url().includes("/profesores") && response.status() === 200, { timeout: 15000 }),
      page.goto(`${baseUrl}/maestros`, { waitUntil: "domcontentloaded" })
    ]);
    await page.waitForFunction(() => document.body.innerText.includes("Profesor Demo"), { timeout: 15000 });
    const maestros = await page.evaluate(() => ({
      hasSearch: [...document.querySelectorAll('input[type="text"], input[type="search"]')].some(input => input.getAttribute("placeholder")?.includes("Buscar")),
      hasStatusFilter: [...document.querySelectorAll("select")].some(select => [...select.options].some(option => option.textContent?.includes("Activos"))),
      hasSharedTable: Boolean(document.querySelector("table.gl-data-table")),
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    assert.ok(maestros.hasSearch, `No aparece búsqueda en Maestros/${viewport.name}`);
    assert.ok(maestros.hasStatusFilter, `No aparece filtro de estatus en Maestros/${viewport.name}`);
    assert.ok(maestros.hasSharedTable, `No aparece tabla estandarizada en Maestros/${viewport.name}`);
    assert.ok(maestros.scrollWidth <= maestros.width + 1, `Maestros desborda en ${viewport.name}`);
    await page.screenshot({ path: `${outputDir}/maestros-${viewport.name}.png`, fullPage: true });

    await Promise.all([
      page.waitForResponse(response => response.url().includes("/reportes/pagos") && response.status() === 200, { timeout: 15000 }),
      page.goto(`${baseUrl}/reportes/cobranza`, { waitUntil: "domcontentloaded" })
    ]);
    await page.waitForFunction(() => document.body.innerText.includes("Reporte de Cobranza"), { timeout: 15000 });
    const cobranza = await page.evaluate(() => ({
      hasSharedFilters: Boolean(document.querySelector(".gl-filter-toolbar")),
      hasSharedTable: Boolean(document.querySelector("table.gl-data-table")),
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    assert.ok(cobranza.hasSharedFilters, `No aparece barra de filtros común en Cobranza/${viewport.name}`);
    assert.ok(cobranza.hasSharedTable, `No aparece tabla estandarizada en Cobranza/${viewport.name}`);
    assert.ok(cobranza.scrollWidth <= cobranza.width + 1, `Cobranza desborda en ${viewport.name}`);
    await page.screenshot({ path: `${outputDir}/cobranza-${viewport.name}.png`, fullPage: true });

    assert.deepEqual(pageErrors, [], `Errores JavaScript en rutas autenticadas ${viewport.name}`);
    console.log(`Visual smoke OK ${viewport.name}: login, dashboard, pagos, maestros y cobranza ${JSON.stringify({ dashboard, pagos: { hasNavigation: pagos.hasNavigation, width: pagos.width, scrollWidth: pagos.scrollWidth }, maestros, cobranza })}`);
    await page.close();
  }
} finally {
  await browser.close();
}
