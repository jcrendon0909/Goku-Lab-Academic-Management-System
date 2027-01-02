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
    const page = await browser.newPage({ viewport });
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
    console.log(`Visual smoke OK ${viewport.name}: ${JSON.stringify(layout)}`);
    await page.close();
  }
} finally {
  await browser.close();
}
