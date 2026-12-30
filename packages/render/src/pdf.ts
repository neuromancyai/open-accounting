import { existsSync } from "node:fs";
import { chromium, type Browser } from "playwright-core";
import { templateAsset, type TemplateInput } from "./assets.js";
import { RendererBusy } from "./renderer.js";

type PrintDocument = { html: string; policy: string; base: string; files: TemplateInput };

// Use the system browser or a Playwright Chromium installation.
const executablePath = process.env.CHROME_PATH || [
  chromium.executablePath(),
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/chromium", "/usr/bin/google-chrome", "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find(path => existsSync(path));

async function print(browser: Browser, { html, policy, base, files }: PrintDocument) {
  // No session, live asset grants, or network access. Serve the document and its
  // own files in memory, including imports and URLs relative to stylesheets.
  const context = await browser.newContext({ offline: true, serviceWorkers: "block", acceptDownloads: false });
  const url = base + "index.html";
  let loaded = false;
  let failed = false;
  await context.route("**/*", async route => {
    const request = route.request();
    const target = request.url();
    if (!loaded && target === url && request.isNavigationRequest()) {
      loaded = true;
      return route.fulfill({ contentType: "text/html; charset=utf-8", headers: { "content-security-policy": policy }, body: html });
    }
    if (target.startsWith(base) && request.method() === "GET" && !request.isNavigationRequest()) {
      const asset = await templateAsset(files, target.slice(base.length));
      if (asset) return route.fulfill({
        contentType: asset.mime,
        headers: { "access-control-allow-origin": "*", "x-content-type-options": "nosniff" },
        body: asset.bytes,
      });
    }
    failed = true;
    return route.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", () => { failed = true; });
  page.on("requestfailed", () => { failed = true; });
  await page.emulateMedia({ media: "print" });
  await page.goto(url, { waitUntil: "load" });
  await page.evaluate(async () => {
    // Themes can wait for asynchronous work by assigning a promise during load.
    await (window as Window & { invoiceReady?: Promise<unknown> }).invoiceReady;
    await document.fonts.ready;
    await Promise.all(Array.from(document.images).filter(img => img.src).map(img => img.decode()));
  });
  if (failed || page.url() !== url) throw new Error("invalid-template");
  const pdf = await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true });
  if (failed || page.url() !== url) throw new Error("invalid-template");
  return pdf;
}

let active = 0;
export async function renderPdf(document: PrintDocument): Promise<Buffer> {
  if (active >= 2) throw new RendererBusy();
  if (!executablePath) throw new Error("Set CHROME_PATH to a Chromium browser executable");
  active++;
  let browser: Browser | undefined;
  let timer: NodeJS.Timeout | undefined;
  try {
    browser = await chromium.launch({ executablePath, headless: true, chromiumSandbox: true, timeout: 10_000 });
    return await Promise.race([
      print(browser, document),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("pdf-timeout")), 15_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    await browser?.close().catch(() => {});
    active--;
  }
}
