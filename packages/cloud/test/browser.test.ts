import { buffer as streamBuffer } from "node:stream/consumers";
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium, type Locator } from "playwright-core";
import { createApp } from "../src/index.js";
import { Code, Key, AuthSession, Membership, Recovery, User } from "../src/db.js";
import { runImport } from "../src/imports.js";
import { runRecognition } from "../src/recognition.js";
import { compareRecognition, createRecognizer } from "@open-accounting/intelligence";
import { testDatabase } from "./fixture.js";

const browserPath = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const available = process.env.TEST_DATABASE_URL && existsSync(browserPath);
const flow = available ? test : test.skip;

async function checkPlans(cards: Locator, layout: "row" | "column") {
  const bounds = await cards.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
  assert.equal(bounds.length, 3);
  for (const [index, box] of bounds.entries()) {
    assert.ok(box.width > 0 && box.height > 0);
    if (!index) continue;
    const previous = bounds[index - 1];
    if (layout === "row") {
      assert.ok(previous.right <= box.left && Math.abs(previous.top - box.top) < 1);
    } else {
      assert.ok(previous.bottom <= box.top && Math.abs(previous.left - box.left) < 1);
    }
  }
  const [free, personal, enterprise] = (await cards.allInnerTexts()).map((text) => text.replace(/\s+/g, " "));
  assert.match(free, /Free\s*Zdarma\s*1 subjekt\s*5 kontaktů\s*10 faktur ročně/i);
  assert.match(free, /Vydané a přijaté dohromady\s*5 spuštění AI agenta\s*Na vyzkoušení/i);
  assert.match(personal, /Personal\s*Připravujeme\s*200\s*Kč\s*za subjekt měsíčně/i);
  assert.match(personal, /2 subjekty\s*100 kontaktů\s*100 faktur ročně na subjekt\s*Vydané a přijaté dohromady/i);
  assert.match(personal, /50 spuštění AI agenta měsíčně\s*Menší modely, pomalejší zpracování/i);
  assert.match(enterprise, /Enterprise\s*Připravujeme\s*Na dotaz/i);
  assert.match(enterprise, /Neomezený počet subjektů\s*Neomezený počet kontaktů\s*Neomezený počet faktur/i);
  assert.match(enterprise, /AI agenti bez omezení/i);
}

flow(
  "passkeys, profile and subject wizard, ARES, dashboards, invoices and owner recovery",
  { timeout: process.env.OA_PREVIEW ? 210_000 : 180_000 },
  async (t) => {
    // Close Chrome's connections before asking the HTTP server to drain.
    const browser = await chromium.launch({ executablePath: browserPath, headless: true });
    t.after(() => browser.close());
    const db = await testDatabase();
    t.after(() => db.close());
    const messages: string[] = [];
    const port = Number(process.env.TEST_PORT ?? 14316);
    const origin = "http://localhost:" + port;
    const searches: string[] = [];
    const lookups: string[] = [];
    let releaseProfile!: () => void;
    const profileRequest = new Promise<void>((resolve) => {
      releaseProfile = resolve;
    });
    let releaseSlow!: () => void;
    const slowRequest = new Promise<void>((resolve) => {
      releaseSlow = resolve;
    });
    const app = createApp({
      db,
      origin,
      vatLookup: async (dic) => ({ dic, type: "not-found", generatedOn: "2026-01-01", accounts: [] }),
      send: async (_, title, body) => {
        messages.push(title + " " + body);
      },
      search: async ({ name, start }) => {
        searches.push(name);
        if (name === "Eva Nová") {
          await profileRequest;
          return {
            total: 2,
            matches: [
              { kind: "osvc", ico: "33333333", name, seat: "Praha" },
              { kind: "osvc", ico: "44444444", name, seat: "Olomouc" },
            ],
            next: null,
          };
        }
        if (name === "Škoda") {
          const matches = ["Auto", "Elektro", "Stavby", "Energo", "Servis", "Doprava"].map((suffix, index) => ({
            kind: "company" as const,
            name: "Škoda " + suffix + " a.s.",
            ico: String(10000000 + index),
            seat: "Plzeň",
          }));
          return { total: 6, matches: matches.slice(start, start + 5), next: start ? null : 5 };
        }
        if (name === "Unknown" || name === "skoda aut") return { total: 0, matches: [], next: null };
        return {
          total: 2,
          next: null,
          matches: [
            { kind: "osvc", ico: "33333333", name, seat: "Praha" },
            { kind: "osvc", ico: "11111111", name, seat: "Brno", dic: "CZ11111111" },
          ],
        };
      },
      lookup: async (ico) => {
        lookups.push(ico);
        if (ico === "99999999") await slowRequest;
        if (ico === "11111111")
          return {
            ico,
            name: "Martin Veselý",
            seat: "Brno",
            dic: "CZ" + ico,
            kind: "osvc",
            registry: { type: "trade" },
          };
        if (ico === "55555555") return { ico, name: "Jan Malý", seat: "Brno", dic: "CZ" + ico, kind: "osvc" };
        return {
          ico,
          name: "Pokus, s.r.o.",
          seat: "Praha",
          kind: "company",
          registry: { type: "commercial", court: "KSBR", section: "C", entry: "10" },
        };
      },
    });
    app.listen({ hostname: "127.0.0.1", port }, (server) => {
      t.after(async () => {
        await server.stop();
      });
    });
    const context = await browser.newContext({ viewport: { width: 1370, height: 875 } });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    const add = (transport: "internal" | "hybrid" = "internal") =>
      cdp.send("WebAuthn.addVirtualAuthenticator", {
        options: {
          protocol: "ctap2",
          transport,
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      });
    const { authenticatorId } = await add("hybrid");
    page.setDefaultTimeout(4500);
    const errors: string[] = [];
    let bookLoads = 0;
    const passkeyRequests: string[] = [];
    page.on("request", (r) => {
      const { pathname } = new URL(r.url());
      if (pathname.endsWith("/book")) bookLoads++;
      if (pathname.startsWith("/api/auth/")) passkeyRequests.push(pathname);
    });
    page.on("console", (m) => {
      if (m.type() === "error") console.log(m.text().slice(0, 160));
    });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", (r) => {
      if (r.status() >= 400) console.log(r.status(), new URL(r.url()).pathname);
    });
    const action = (a: string) =>
      page
        .locator('[data-action="' + a + '"]')
        .last()
        .click();
    const fill = (k: string, v: string) => page.locator('input[name="' + k + '"]').fill(v);
    const submit = () => page.locator("form button[type=submit]").click();
    const wait = async (s: string) => {
      await page.locator(s).first().waitFor();
    };
    const hide = async () =>
      page.locator(".account-page, [role=dialog], [data-document-editor]").first().waitFor({ state: "hidden" });
    const email = "ui-" + crypto.randomUUID() + "@example.test";
    async function interruptCreation() {
      await wait("[data-action=enroll]");
      const before = passkeyRequests.length;
      await page.evaluate(() => {
        const credentials = navigator.credentials;
        const create = credentials.create.bind(credentials);
        credentials.create = async () => {
          credentials.create = create;
          throw new DOMException("Test provider detail", "NotAllowedError");
        };
      });
      await action("enroll");
      await wait("[data-action=enroll-local]");
      assert.equal(passkeyRequests.length, before);
      const message = await page.locator(".MuiAlert-message").innerText();
      assert.match(message, /uložení klíče/);
      assert.ok(!message.includes("Test provider detail"));
    }
    async function confirm(code?: string) {
      await fill("email", email);
      await submit();
      await wait("[name=pin]");
      const pin = messages.at(-1)?.match(/\d{8}/)?.[0];
      assert.ok(pin);
      await fill("pin", pin);
      if (code) await fill("code", code);
      await submit();
    }
    async function preview(name: string) {
      if (!process.env.OA_PREVIEW) return;
      await page.waitForTimeout(200);
      await page.screenshot({ path: ".data/" + name + ".png", fullPage: true });
      await page.setViewportSize({ width: 375, height: 812 });
      await page.waitForTimeout(160);
      await page.screenshot({ path: ".data/" + name + "-mobile.png", fullPage: true });
      await page.setViewportSize({ width: 1370, height: 875 });
    }
    try {
      const statsResponse = page.waitForResponse((response) => response.url() === origin + "/api/stats");
      await page.goto(origin, { waitUntil: "networkidle" });
      const stats = await (await statsResponse).json();
      await wait(".welcome + .live-stats time");
      assert.equal(await page.locator(".live-stats time").textContent(), `Za rok ${stats.year}`);
      const values = await page.locator(".live-stats dd").allTextContents();
      assert.deepEqual(
        values.map((value) => value.replace(/\s/g, "")),
        [String(stats.users), String(stats.invoices), stats.totalCzk.replace(/\.00$/, "").replace(".", ",") + "Kč"],
      );
      assert.match(await page.locator(".live-stats").innerText(), /Vydané a přijaté faktury/);
      const illustration = page.locator(".welcome .example-sheet");
      assert.ok(await illustration.isVisible());
      if (process.env.OA_PREVIEW) await page.screenshot({ path: ".data/landing.png" });
      await page.setViewportSize({ width: 390, height: 844 });
      assert.ok(await illustration.isHidden());
      assert.ok(await page.locator(".live-stats").isVisible());
      const pricing = page.locator("#tarify");
      const plans = pricing.locator(".plans article");
      const selfHost = pricing.locator("article.self-host");
      const checkPricing = async (layout: "row" | "column") => {
        await checkPlans(plans, layout);
        const section = await pricing.boundingBox();
        const grid = await pricing.locator(".plans").boundingBox();
        const card = await selfHost.boundingBox();
        assert.ok(section && grid && card && card.y >= grid.y + grid.height);
        assert.ok(card.x >= section.x && card.x + card.width <= section.x + section.width);
        assert.ok(card.y + card.height <= section.y + section.height);
      };
      await checkPricing("column");
      const flow = page.locator("#doklady .document");
      assert.equal(await flow.count(), 7);
      assert.ok(
        await flow.evaluateAll((nodes) =>
          nodes.every((n) => {
            const box = n.getBoundingClientRect();
            return box.left >= 0 && box.right <= document.documentElement.clientWidth;
          }),
        ),
      );
      if (process.env.OA_PREVIEW) await page.screenshot({ path: ".data/mobile.png", fullPage: true });
      await page.setViewportSize({ width: 1370, height: 875 });
      assert.ok(await illustration.isVisible());
      assert.equal(await page.locator("h1").textContent(), "Otevřené účetnictví pro firmy a OSVČ");
      const nonce = await page.locator('meta[name="style-nonce"]').getAttribute("content");
      const styleNonces = await page.locator("style[data-emotion]").evaluateAll((styles) => styles.map((s) => s.nonce));
      assert.ok(nonce && styleNonces.length > 0 && styleNonces.every((value) => value === nonce));
      assert.equal(await page.locator('link[rel="stylesheet"]').count(), 0);
      assert.equal(await page.locator("#zapati .launch-foot a").getAttribute("href"), "https://neuromancy.ai/");
      assert.equal(await page.locator('[href="/demo"]').count(), 0);
      assert.match(await page.locator(".welcome .intro p").innerText(), /programovatelné$/);
      assert.equal(await page.locator('[data-action="sign-in"]').getAttribute("href"), "/sign-in");
      assert.equal(await page.locator('.intro [data-action="sign-up"]').getAttribute("href"), "/sign-up");
      assert.equal(await page.locator('.intro [data-action="sign-in"]').count(), 0);
      assert.equal(await page.locator('[data-action="more"]').innerText(), "Zjistit víc");
      const historyLength = await page.evaluate(() => history.length);
      const inView = async (id: string) => {
        await page.waitForFunction((id) => {
          if (document.activeElement?.id !== id) return false;
          const box = document.activeElement.getBoundingClientRect();
          return Math.abs(id === "zapati" ? box.bottom - innerHeight : box.top) < 0.5;
        }, id);
        assert.equal(await page.locator("#" + id).evaluate((panel) => getComputedStyle(panel).outlineStyle), "none");
        assert.equal(page.url(), origin + "/");
        assert.equal(await page.evaluate(() => history.length), historyLength);
      };
      await page.setViewportSize({ width: 1366, height: 647 });
      await page.emulateMedia({ reducedMotion: "no-preference" });
      assert.ok(
        await page
          .locator("[data-landing] > section:not(#zapati)")
          .evaluateAll((panels) => panels.every((panel) => panel.getBoundingClientRect().height === innerHeight)),
      );
      assert.ok(await page.locator("[data-landing] > section#zapati").evaluate((el) => el.clientHeight < innerHeight));
      await page.mouse.wheel(0, 120);
      await inView("doklady");
      // Real wheel events can reverse before the browser paints the first frame.
      // Sequential Playwright mouse calls are too far apart to cover this case.
      await page.evaluate(async () => {
        for (const deltaY of [120, -120, 120, -120]) {
          window.dispatchEvent(new WheelEvent("wheel", { deltaY, cancelable: true }));
          await new Promise((resolve) => setTimeout(resolve, 6));
        }
      });
      await page.waitForTimeout(500);
      await inView("doklady");
      // Keep turning the wheel after reversing, without waiting for an idle gap.
      await page.evaluate(async () => {
        const notch = (deltaY: number) => window.dispatchEvent(new WheelEvent("wheel", { deltaY, cancelable: true }));
        notch(120);
        await new Promise((resolve) => setTimeout(resolve, 100));
        for (let i = 0; i < 12; i++) {
          notch(-120);
          await new Promise((resolve) => setTimeout(resolve, 45));
        }
      });
      await inView("uvod");
      await page.keyboard.press("ArrowDown");
      await inView("doklady");
      await page.mouse.wheel(0, 4000);
      await page.mouse.wheel(0, 1800);
      await inView("spoluprace");
      // A single trackpad swipe can outlast the animation. Check the actual
      // destination after reversing, not just alignment with any section.
      await page.evaluate(async () => {
        const up = [
          -4, -10, -15, -30, -70, -105, -132, -120, -106, -93, -85, -65, -46, -38, -30, -29, -23, -20, -20, -18, -15,
          -10, -6, -2,
        ];
        for (const deltaY of [...up, 6, 14, 27, 60, 55, 33, 12, 6, 3, 1, -2, -4, -7, -4, -2, -1]) {
          window.dispatchEvent(new WheelEvent("wheel", { deltaY, cancelable: true }));
          await new Promise((resolve) => setTimeout(resolve, 24));
        }
      });
      await page.waitForFunction(() => !document.documentElement.hasAttribute("data-section-motion"));
      await inView("spoluprace");
      await page.keyboard.press("PageUp");
      await inView("doklady");
      await page.keyboard.press("ArrowUp");
      await inView("uvod");
      // Start a second distinct gesture while the first transition is still moving.
      await page.mouse.wheel(0, 120);
      await page.waitForFunction(() => window.scrollY > window.innerHeight * 0.85);
      await page.mouse.wheel(0, 120);
      await inView("spoluprace");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("ArrowUp");
      await inView("uvod");
      await page.setViewportSize({ width: 1370, height: 875 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await action("more");
      await inView("doklady");
      await page.keyboard.press("Tab");
      assert.ok(await page.locator("#doklady :focus").count());
      await flow.filter({ hasText: "DL-032" }).click();
      await wait("#doklady .record:has-text('DL-023')");
      await page.locator("#doklady .next").click();
      await inView("spoluprace");
      const scene = page.locator("#spoluprace svg[role=img]");
      assert.equal(await page.locator("#spoluprace button:not(.next)").count(), 0);
      assert.ok(await scene.evaluate((el) => (el as SVGSVGElement).animationsPaused()));
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.waitForFunction(
        () => !document.querySelector<SVGSVGElement>("#spoluprace svg[role=img]")?.animationsPaused(),
      );
      await page.locator("#spoluprace .next").click();
      await inView("propojeni");
      await page.waitForFunction(() =>
        document.querySelector<SVGSVGElement>("#spoluprace svg[role=img]")?.animationsPaused(),
      );
      await wait("#propojeni .code:has-text('totalCzk')");
      await page.getByRole("button", { name: "POHODA XML" }).click();
      await wait("#propojeni .code:has-text('issuedInvoice')");
      assert.doesNotMatch(await page.locator("#propojeni").innerText(), /Vytvořit účet|Zpět nahoru/i);
      await page.locator("#propojeni .next").click();
      await inView("tarify");
      await checkPricing("row");
      for (const card of await plans.all()) {
        assert.equal(await card.getByRole("link").getAttribute("href"), "/sign-up");
      }
      assert.match(await selfHost.innerText(), /Vlastní server.*Open Accounting/is);
      const github = selfHost.getByRole("link", { name: /GitHub/i });
      assert.match(
        (await github.getAttribute("href")) ?? "",
        /^https:\/\/github\.com\/neuromancyai\/open-accounting(?:#start)?$/,
      );
      await page.keyboard.press("ArrowDown");
      await inView("zapati");
      await page.keyboard.press("ArrowUp");
      await inView("tarify");
      await page.locator('nav [aria-controls="propojeni"]').click();
      await inView("propojeni");
      await page.locator('nav [aria-controls="tarify"]').click();
      await inView("tarify");
      await page.locator('nav [aria-controls="uvod"]').click();
      await inView("uvod");
      await page.locator('nav [aria-controls="tarify"]').click();
      await inView("tarify");
      await page.keyboard.press("ArrowDown");
      await inView("zapati");
      await page.locator('#zapati button[aria-controls="uvod"]').filter({ hasText: "Zpět nahoru" }).click();
      await inView("uvod");
      await action("sign-up");
      await page.waitForURL(origin + "/sign-up");
      await wait(".account-page");
      assert.equal(await page.locator(".live-stats").count(), 0);
      await page.reload();
      await page.locator('.account-alt a[href="/sign-in"]').click();
      await page.waitForURL(origin + "/sign-in");
      await page.reload();
      await page.locator('.account-alt a[href="/sign-up"]').click();
      await page.waitForURL(origin + "/sign-up");
      await confirm();
      await interruptCreation();
      await action("enroll");
      await wait(".codes");
      assert.deepEqual(passkeyRequests, ["/api/auth/mail", "/api/auth/confirm", "/api/auth/sign-up"]);
      const backup = await page.locator(".codes code").allTextContents();
      assert.equal(backup.length, 8);
      await action("saved");
      await hide();
      await page.waitForURL(origin + "/");
      await wait("[name=firstName]");
      await page.reload();
      await wait("[name=firstName]");
      assert.equal(page.url(), origin + "/");
      await page.goto(origin + "/subjects/new");
      await page.waitForURL(origin + "/");
      await wait("[name=firstName]");
      await action("logout");
      await wait(".welcome");
      await page.goto(origin + "/subjects");
      await page.waitForURL(origin + "/");
      await wait(".welcome");
      await page.goto(origin + "/subjects/new");
      await page.waitForURL(origin + "/sign-in");
      await action("sign-in-passkey");
      await page.waitForURL(origin + "/");
      assert.deepEqual(passkeyRequests.slice(-2), ["/api/auth/sign-in/options", "/api/auth/sign-in"]);
      await wait("[name=firstName]");
      const wizardLayout = () =>
        page.locator(".setup-panel, .setup-form .MuiInputBase-root, .setup-actions button").evaluateAll((nodes) =>
          nodes.map((node) => {
            const { x, y, width, height } = node.getBoundingClientRect();
            return [x, y, width, height];
          }),
        );
      await preview("profile");
      const desktopLayout = await wizardLayout();
      const firstNameInput = await page.locator('[name="firstName"]').elementHandle();
      await submit();
      await wait("[name=firstName][aria-invalid=true]");
      await wait("[name=lastName][aria-invalid=true]");
      const feedback = page.locator(".setup-form .field-feedback");
      const feedbackSpacing = () =>
        feedback.first().evaluate((line) => {
          const input = line.closest(".MuiFormControl-root")!.querySelector(".MuiInputBase-root")!;
          return line.getBoundingClientRect().top - input.getBoundingClientRect().bottom;
        });
      const profileSpacing = await feedbackSpacing();
      assert.ok(profileSpacing > 0);
      assert.deepEqual(await feedback.allTextContents(), ["Pole je povinné", "Pole je povinné"]);
      assert.deepEqual(await wizardLayout(), desktopLayout);
      await preview("profile-required");
      await page.setViewportSize({ width: 320, height: 700 });
      const phoneLayout = await wizardLayout();
      await fill("firstName", "Eva4");
      await fill("lastName", "A".repeat(81));
      await page.getByText("Pouze písmena, mezery, spojovníky a apostrofy", { exact: true }).waitFor();
      await page.getByText("Zadejte nejvýše 80 znaků", { exact: true }).waitFor();
      assert.deepEqual(await wizardLayout(), phoneLayout);
      const clipped = feedback.first().locator(".field-message");
      assert.ok(
        await clipped.evaluate(
          (node) => node.scrollWidth > node.clientWidth && getComputedStyle(node).textOverflow === "ellipsis",
        ),
      );
      await clipped.hover();
      await wait("[role=tooltip]");
      await page.mouse.move(1, 1);
      await page.setViewportSize({ width: 1370, height: 875 });
      assert.deepEqual(await wizardLayout(), desktopLayout);
      await preview("profile-limits");
      await fill("firstName", "Eva");
      await fill("lastName", "Nová");
      await wait("[name=firstName][aria-invalid=false]");
      await wait("[name=lastName][aria-invalid=false]");
      assert.deepEqual(await feedback.allTextContents(), ["", ""]);
      assert.deepEqual(await wizardLayout(), desktopLayout);
      assert.ok(await firstNameInput!.evaluate((input) => input.isConnected));
      await submit();
      try {
        await wait('form button[aria-busy="true"] [role=progressbar]');
        assert.ok(await page.locator("form button[type=submit]").isDisabled());
        assert.equal(await page.locator("[name=ico]").count(), 0);
        await preview("profile-loading");
      } finally {
        releaseProfile();
      }
      await wait("[name=ico]");
      assert.deepEqual(await page.locator(".setup .MuiStepLabel-label").allTextContents(), [
        "Uživatel",
        "Subjekt",
        "Evidence a DPH",
        "Tarif",
      ]);
      const wizardWidth = async () =>
        page.locator(".setup-panel").evaluate((node) => node.getBoundingClientRect().width);
      assert.equal(await wizardWidth(), desktopLayout[0][2]);
      assert.equal(
        await page
          .locator(
            ".setup-panel h1, .setup-panel p:not(.MuiFormHelperText-root), [data-action=manual], [data-action=ares], [name=query]",
          )
          .count(),
        0,
      );
      for (const field of ["name", "ico", "dic", "seat"]) await wait("[name=" + field + "]");
      const subjectName = page.locator("input[role=combobox][name=name]");
      await wait("input[name=name]:focus[aria-expanded=true]");
      assert.equal(page.url(), origin + "/");
      assert.equal(await subjectName.inputValue(), "Eva Nová");
      assert.equal(await page.locator("[name=ico]").inputValue(), "");
      assert.equal(await page.locator("[role=listbox] [role=option]").count(), 2);
      assert.equal(await page.locator(".setup-results").count(), 0);
      await preview("profile-suggestions");
      await page.setViewportSize({ width: 375, height: 812 });
      await page.waitForFunction(() => {
        const input = document.querySelector(".setup-subject .MuiAutocomplete-root")?.getBoundingClientRect();
        const menu = document.querySelector(".setup-suggestions")?.getBoundingClientRect();
        return input && menu && Math.abs(input.x - menu.x) < 1 && Math.abs(input.width - menu.width) < 1;
      });
      await page.setViewportSize({ width: 1370, height: 875 });
      await subjectName.press("ArrowDown");
      await subjectName.press("ArrowDown");
      await subjectName.press("Enter");
      assert.equal(await page.locator("[role=listbox]").count(), 0);
      assert.equal(await page.locator("[name=ico]").inputValue(), "44444444");
      assert.equal(await page.locator("[name=seat]").inputValue(), "Olomouc");
      await preview("subject");
      await subjectName.press("ArrowDown");
      await wait('[role=listbox] [data-match="33333333"]');
      await subjectName.press("Escape");
      assert.equal(await page.locator("[name=ico]").inputValue(), "44444444");
      await action("back");
      await submit();
      await fill("name", "Martin");
      await fill("name", "Martin Veselý");
      await wait("[data-match]");
      assert.deepEqual(searches, ["Eva Nová", "Martin Veselý"]);
      assert.equal(await page.locator("[name=ico]").inputValue(), "");
      assert.equal(await page.locator("[name=seat]").inputValue(), "");
      assert.equal(await page.locator("[data-match]").count(), 2);
      await preview("matches");
      await page.locator('[data-match="11111111"]').click();
      assert.equal(await page.locator("[name=name]").inputValue(), "Martin Veselý");
      assert.equal(await page.locator("[name=seat]").inputValue(), "Brno");
      assert.equal(await page.locator("[name=dic]").inputValue(), "CZ11111111");
      assert.equal(await page.locator("[name=registry]").count(), 0);
      await preview("details");
      await submit();
      assert.equal(await page.locator("[name=vatStatus]").inputValue(), "");
      assert.equal(await page.locator(".MuiStepper-root").getByText("Evidence a DPH", { exact: true }).count(), 1);
      assert.equal(await page.locator(".regime-form h1").count(), 0);
      assert.equal(await wizardWidth(), desktopLayout[0][2]);
      assert.equal(await page.getByText(/Výchozí stav pro rok/).count(), 0);
      assert.equal(await page.locator("[data-action=vat-change], [name=vatFrom]").count(), 0);
      assert.equal(await page.locator("[name=regime]:checked").count(), 0);
      await page.locator("[name=regime][value=accounting]").check();
      const regimeLayout = await wizardLayout();
      const [, , expensesBox, ...actions] = regimeLayout;
      const actionsTop = Math.min(...actions.map((box) => box[1]));
      const actionGap = actionsTop - expensesBox[1] - expensesBox[3];
      assert.ok(actionGap >= 20 && Math.round(actionGap) <= 26);
      await submit();
      await wait("[name=vatStatus][aria-invalid=true]");
      assert.deepEqual(await wizardLayout(), regimeLayout);
      const vatMessage = await page.locator(".regime-form .field-message").boundingBox();
      const expenseLabel = await page.locator(".expense-method .MuiInputLabel-root").boundingBox();
      assert.ok(vatMessage && expenseLabel);
      const labelGap = expenseLabel.y - vatMessage.y - vatMessage.height;
      assert.ok(labelGap >= 6 && labelGap <= 12, `Unexpected gap below the VAT error: ${labelGap}px`);
      await page.locator("[name=regime][value=undecided]").check();
      await page.locator("[name=vatStatus]").selectOption("payer");
      assert.equal(page.url(), origin + "/");
      await preview("regime");
      await action("back");
      assert.equal(await page.locator("[name=name]").inputValue(), "Martin Veselý");
      assert.equal(await page.locator("[name=dic]").inputValue(), "CZ11111111");
      assert.equal(await page.locator("[name=registry]").count(), 0);
      await submit();
      assert.equal(await page.locator("[name=vatStatus]").inputValue(), "payer");
      assert.ok(await page.locator("[name=regime][value=undecided]").isChecked());
      await submit();
      await wait("[data-step=plan]");
      assert.equal(await page.locator(".setup-panel").count(), 0);
      const planOptions = page.locator(".plan-options > label");
      await checkPlans(planOptions, "row");
      for (const [index, id] of ["free", "personal", "enterprise"].entries()) {
        const radio = planOptions.nth(index).locator("input[type=radio][name=plan]");
        assert.equal(await radio.inputValue(), id);
        assert.equal(await radio.isEnabled(), id === "free");
        assert.equal(await radio.isChecked(), id === "free");
      }
      await preview("plan");
      await page.setViewportSize({ width: 320, height: 700 });
      await checkPlans(planOptions, "column");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await page.setViewportSize({ width: 1370, height: 875 });
      await action("back");
      assert.equal(await page.locator("[name=vatStatus]").inputValue(), "payer");
      assert.ok(await page.locator("[name=regime][value=undecided]").isChecked());
      await submit();
      await wait("[data-step=plan]");
      const onboarding = page.waitForRequest((r) => r.url().endsWith("/api/onboarding"));
      await page.getByRole("button", { name: "Začít účtovat" }).click();
      assert.equal((await onboarding).postDataJSON().plan, "free");
      await wait(".dashboard");
      assert.match(await page.locator(".subject-summary").innerText(), /Pouze fakturace/);
      const sidebar = page.locator("aside:has([data-action=switch])");
      const switcher = sidebar.locator("button[data-action=switch]");
      const sidebarToggle = sidebar.locator("[data-action=toggle-sidebar]");
      const collapse = sidebarToggle.and(sidebar.getByRole("button", { name: "Sbalit panel", expanded: true }));
      const expand = sidebarToggle.and(sidebar.getByRole("button", { name: "Rozbalit panel", expanded: false }));
      const sidebarLayout = () =>
        sidebar.evaluate((panel) => ({
          centers: Array.from(
            panel.querySelectorAll(".brand img, nav svg, .company > svg:first-of-type, .sidebar-toggle svg"),
            (icon) => {
              const { x, y, width, height } = icon.getBoundingClientRect();
              // Rotating the chevron can introduce subpixel floating-point noise.
              return [x + width / 2, y + height / 2].map((center) => Number(center.toFixed(2)));
            },
          ),
          heights: Array.from(panel.querySelectorAll("nav h2, .company"), (el) => el.getBoundingClientRect().height),
        }));
      // Capture the transition in the same frame as the real keyboard or pointer action.
      const watchSidebarWidth = () =>
        sidebar.evaluateHandle((panel) => {
          const capture: { motion?: Animation } = {};
          const observer = new MutationObserver(() => {
            observer.disconnect();
            const motion = panel
              .getAnimations()
              .find((a) => a instanceof CSSTransition && a.transitionProperty === "width");
            if (!motion) return;
            motion.pause();
            motion.currentTime = Number(motion.effect!.getTiming().duration) / 2;
            capture.motion = motion;
          });
          observer.observe(panel, { attributes: true, attributeFilter: ["data-collapsed"] });
          return capture;
        });
      const drawerMaxWidth = 1280;
      const checkSidebar = async () => {
        const desktop = page.viewportSize()!.width > drawerMaxWidth;
        assert.equal(await sidebar.locator("[data-action=home]").count(), desktop ? 1 : 0);
        assert.equal(await sidebarToggle.count(), desktop ? 1 : 0);
        assert.match(await switcher.innerText(), /Martin Veselý.*2026.*CZK/s);
        assert.doesNotMatch(await sidebar.innerText(), /Eva Nová|Odhlásit se|Nástroje|Kalkulačka DPH|Zabezpečení/i);
        assert.equal(await sidebar.locator(".user, [data-action=user-menu], [data-action=logout]").count(), 0);
        const nav = await sidebar.locator("nav").boundingBox();
        const button = await switcher.boundingBox();
        const panel = await sidebar.boundingBox();
        assert.ok(nav && button && panel && button.y >= nav.y + nav.height - 1);
        const bottom = desktop ? await collapse.boundingBox() : button;
        assert.ok(bottom && (!desktop || bottom.y >= button.y + button.height));
        assert.ok(Math.abs(panel.y + panel.height - bottom.y - bottom.height) < button.height);
      };
      const dashboard = page.url();
      const workspaceHeader = page.locator("header:has([data-action=user-menu])");
      const home = page.locator("a[data-action=home]");
      const checkBrandBorder = async () => {
        const panel = await sidebar.boundingBox();
        const brand = await home.boundingBox();
        const header = await workspaceHeader.boundingBox();
        assert.ok(panel && brand && header);
        assert.equal(brand.width, panel.width);
        assert.equal(brand.y + brand.height, header.y + header.height);
        assert.equal(
          await home.evaluate((el) => getComputedStyle(el).borderBottom),
          await switcher.evaluate((el) => getComputedStyle(el).borderBottom),
        );
      };
      const checkHeaderText = async () => {
        const mobile = page.viewportSize()!.width <= drawerMaxWidth;
        assert.match((await workspaceHeader.innerText()).trim(), mobile ? /^Open Accounting\s*EN$/ : /^EN$/);
        assert.equal((await home.innerText()).trim(), "Open Accounting");
        assert.equal(await home.getAttribute("href"), new URL(dashboard).pathname);
      };
      const avatar = workspaceHeader.locator("[data-action=user-menu]");
      const profileButton = avatar.and(page.getByRole("button", { name: /Eva Nová/ }));
      const menu = page.getByRole("menu");
      const security = menu.getByRole("menuitem", { name: "Zabezpečení", exact: true });
      const openSecurity = async () => {
        await avatar.click();
        await security.click();
        await page.waitForURL(origin + "/security");
      };
      const logout = menu
        .getByRole("menuitem", { name: "Odhlásit se", exact: true })
        .and(page.locator("[data-action=logout]"));
      const signOut = async () => {
        await avatar.click();
        await logout.click();
      };
      const checkUserMenu = async () => {
        await checkHeaderText();
        const logo = await home.locator('img[src="/favicon.svg"]').boundingBox();
        assert.ok(logo);
        assert.equal(await profileButton.getAttribute("aria-haspopup"), "menu");
        assert.equal(await profileButton.innerText(), "EN");
        const { width, height } = page.viewportSize()!;
        const header = await workspaceHeader.boundingBox();
        assert.ok(header && header.y === 0 && header.x + header.width === width);
        const brand = await home.boundingBox();
        assert.ok(brand && brand.x >= 0 && brand.x < width * 0.25);
        if (width > drawerMaxWidth) {
          const panel = await sidebar.boundingBox();
          assert.ok(panel && panel.x === 0 && panel.y === 0 && panel.height === height && panel.width === header.x);
          assert.ok(logo.x === 24 && Math.abs(logo.y + logo.height / 2 - header.height / 2) <= 1);
        } else {
          assert.equal(header.x, 0);
          const toggle = await workspaceHeader.getByRole("button", { name: "Menu", exact: true }).boundingBox();
          assert.ok(toggle && toggle.x + toggle.width <= brand.x);
        }
        const box = await profileButton.boundingBox();
        assert.ok(box && box.x + box.width <= width && box.x > width * 0.75 && brand.x + brand.width <= box.x);
        await profileButton.press("Enter");
        await logout.waitFor();
        assert.equal(await avatar.getAttribute("aria-expanded"), "true");
        assert.equal(await menu.getByRole("menuitem").count(), 2);
        assert.ok(await menu.getByRole("separator").isVisible());
        assert.equal(await security.getAttribute("href"), "/security");
        if (process.env.OA_PREVIEW) {
          await page.waitForTimeout(250);
          await page.screenshot({ path: `.data/user-menu-${width}.png` });
        }
        await page.keyboard.press("Escape");
        await menu.waitFor({ state: "hidden" });
        await page.locator("header [data-action=user-menu]:focus").waitFor();
        assert.equal(await avatar.getAttribute("aria-expanded"), "false");
      };
      await page.setViewportSize({ width: 1366, height: 768 });
      await checkSidebar();
      await checkBrandBorder();
      assert.ok(await sidebar.locator("nav").evaluate((nav) => nav.scrollHeight <= nav.clientHeight));
      await checkUserMenu();
      const main = page.getByRole("main");
      const sidebarWidth = await sidebar.evaluate((el) => el.clientWidth);
      const mainWidth = await main.evaluate((el) => el.clientWidth);
      const expandedCompact = await sidebarLayout();
      const animated = await watchSidebarWidth();
      await collapse.press("Enter");
      await expand.waitFor();
      const midway = await sidebar.evaluate((el) => el.clientWidth);
      assert.deepEqual(await sidebarLayout(), expandedCompact);
      await animated.evaluate(async ({ motion }) => {
        if (!motion) throw new Error("Missing sidebar width transition");
        motion.play();
        await motion.finished;
      });
      assert.deepEqual(await sidebarLayout(), expandedCompact);
      await page.reload();
      await wait(".dashboard");
      assert.ok(await expand.isVisible());
      await checkBrandBorder();
      assert.ok((await sidebar.evaluate((el) => el.clientWidth)) < midway && midway < sidebarWidth);
      assert.ok((await main.evaluate((el) => el.clientWidth)) > mainWidth);
      if (process.env.OA_PREVIEW) await page.screenshot({ path: ".data/sidebar-collapsed.png" });
      await sidebar.getByRole("link", { name: "Úkoly", exact: true }).hover();
      await page.getByRole("tooltip", { name: "Úkoly" }).waitFor();
      await switcher.and(sidebar.getByRole("button", { name: /Martin Veselý/ })).click();
      await wait("[data-company]");
      await action("close");
      await hide();
      await page.setViewportSize({ width: 1370, height: 875 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const collapsedTall = await sidebarLayout();
      const reduced = await watchSidebarWidth();
      await expand.click();
      await collapse.waitFor();
      assert.equal(await reduced.evaluate(({ motion }) => Boolean(motion)), false);
      assert.equal(await main.evaluate((el) => innerWidth - el.clientWidth), sidebarWidth);
      assert.deepEqual(await sidebarLayout(), collapsedTall);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      assert.equal(await page.getByRole("button", { name: "Obnovit", exact: true }).count(), 0);
      await preview("dashboard");
      const titleStyle = (name: string) =>
        main.getByRole("heading", { name, level: 1, exact: true }).evaluate((el) => {
          const { fontSize, fontWeight, lineHeight, letterSpacing } = getComputedStyle(el);
          return { fontSize, fontWeight, lineHeight, letterSpacing };
        });
      const overviewStyle = await titleStyle("Přehled");
      assert.equal(overviewStyle.fontSize, "24px");
      const clickText = (name: string) => page.getByText(name, { exact: true }).last().click();
      await page.locator("[data-page=inbox]").click();
      assert.deepEqual(await titleStyle("Podklady"), overviewStyle);
      const subject = decodeURIComponent(new URL(dashboard).pathname.split("/").at(-1)!);
      const dropZone = main.getByRole("button", { name: "Vyberte soubory", exact: true });
      await dropZone.waitFor();
      assert.equal(await main.getByText(/^(Zadat ručně$|Nahrát soubory$|Archiv\b)/).count(), 0);
      const checkInboxLayout = async (name: string) => {
        await page.setViewportSize({ width: 1920, height: 1080 });
        await dropZone.hover();
        const headingBox = await main.locator(".bar").boundingBox();
        const dropBox = await dropZone.boundingBox();
        const panesBox = await main.locator(".panes").boundingBox();
        assert.ok(headingBox && dropBox && panesBox);
        assert.ok(headingBox.y + headingBox.height <= dropBox.y && dropBox.y + dropBox.height <= panesBox.y);
        assert.ok(headingBox.width > 1400 && dropBox.height >= 100);
        assert.equal(dropBox.width, headingBox.width);
        assert.equal(panesBox.width, headingBox.width);
        await preview(name);
        await page.setViewportSize({ width: 1370, height: 875 });
      };
      await checkInboxLayout("inbox-empty");
      await dropZone.drop({
        files: {
          name: "rozpoznani.isdoc",
          mimeType: "application/xml",
          buffer: Buffer.from(`<Invoice xmlns="http://isdoc.cz/namespace/2013">
            <DocumentType>1</DocumentType><ID>IS-7826</ID><IssueDate>2026-03-15</IssueDate>
            <LocalCurrencyCode>CZK</LocalCurrencyCode>
            <AccountingSupplierParty><Party><PartyName><Name>Ukázková tiskárna</Name></PartyName></Party></AccountingSupplierParty>
            <LegalMonetaryTotal><TaxInclusiveAmount>1290.00</TaxInclusiveAmount></LegalMonetaryTotal>
            <PaymentMeans><Payment><Details><ID>000019-2000145399</ID><BankCode>0800</BankCode>
              <VariableSymbol>007826</VariableSymbol></Details></Payment></PaymentMeans>
          </Invoice>`),
        },
      });
      const evidenceRow = (name: string) => {
        const row = main.locator("[data-evidence-row]").filter({ hasText: name });
        return {
          row,
          detail: row.locator(".entry"),
          task: row.getByRole("link", { name: "Vytvořit úkol", exact: true }),
          remove: row.getByRole("button", { name: "Odstranit podklad", exact: true }),
        };
      };
      const pendingRow = evidenceRow("rozpoznani.isdoc");
      await pendingRow.detail.waitFor();
      assert.ok(await pendingRow.task.isDisabled());
      assert.ok(await pendingRow.remove.isDisabled());
      const evidencePage = main.getByRole("region", { name: "Detail podkladu", exact: true });
      const evidenceBody = evidencePage.locator(".detail");
      const evidenceHeader = evidencePage.locator("[data-document-header]");
      const evidenceHeading = evidenceHeader.getByRole("heading", { level: 1 });
      const inboxSearch = main.getByRole("searchbox", { name: "Hledat v podkladech" });
      const inboxType = main.getByRole("combobox", { name: "Typ dokumentu", exact: true });
      const createFromEvidence = evidenceHeader.getByRole("link", { name: "Vytvořit úkol", exact: true });
      const removeEvidence = evidenceHeader.getByRole("button", { name: "Odstranit podklad", exact: true });
      const evidenceForm = evidencePage.locator("form");
      const editActions = evidenceForm.getByRole("group", { name: "Úpravy podkladu", exact: true });
      const saveEvidence = editActions.getByRole("button", { name: "Uložit", exact: true });
      const cancelEvidence = editActions.getByRole("button", { name: "Zrušit", exact: true });
      const backToInbox = evidenceHeader.getByRole("button", { name: "Zpět na podklady", exact: true });
      const checkEvidencePage = async () => {
        await evidenceHeading.waitFor();
        assert.ok(await backToInbox.isVisible());
        assert.equal(await main.locator("[data-evidence-row]").count(), 0);
        assert.ok(await dropZone.isHidden());
        assert.ok(await inboxSearch.isHidden());
        assert.equal(await main.locator("input[name=documentType]").count(), 0);
        assert.ok(await main.getByRole("group", { name: "Stav podkladů" }).isHidden());
        assert.ok(await page.getByRole("dialog", { name: "Detail podkladu" }).isHidden());
        assert.ok(await evidencePage.getByRole("button", { name: "Zavřít detail" }).isHidden());
      };
      const checkIdleActions = async () => {
        await editActions.getByText("Uložit", { exact: true }).waitFor();
        await editActions.getByText("Zrušit", { exact: true }).waitFor();
        assert.ok(await saveEvidence.isDisabled());
        assert.ok(await cancelEvidence.isDisabled());
      };
      const checkEvidenceActions = async (disabled: boolean) => {
        assert.equal(await createFromEvidence.isDisabled(), disabled);
        assert.equal(await removeEvidence.isDisabled(), disabled);
        await checkIdleActions();
        assert.ok(await backToInbox.isEnabled());
        assert.equal(await evidencePage.getByText(/^Přiřazené soubory/).count(), 0);
      };
      const checkEditingActions = async () => {
        await saveEvidence.waitFor();
        assert.ok(await saveEvidence.isEnabled());
        assert.ok(await cancelEvidence.isEnabled());
        assert.ok(await editActions.getByText("Uložit", { exact: true }).isVisible());
        assert.ok(await editActions.getByText("Zrušit", { exact: true }).isVisible());
        assert.ok(await backToInbox.isEnabled());
        assert.ok(await createFromEvidence.isHidden());
        assert.ok(await removeEvidence.isHidden());
        assert.equal(await evidenceHeader.getByRole("button").count(), 1);
        assert.ok(await evidenceHeader.evaluate((el) => el.scrollWidth <= el.clientWidth));
      };
      const checkHeaderActions = async () => {
        await checkEvidenceActions(false);
        const source = new URL(page.url()).pathname.split("/").at(-1);
        assert.equal(await createFromEvidence.getAttribute("href"), new URL(dashboard).pathname + "/task?source=" + source);
        const header = await evidenceHeader.boundingBox();
        assert.ok(header && header.x >= 0 && header.x + header.width <= page.viewportSize()!.width + 1);
        assert.ok(await evidenceHeader.evaluate((el) => el.scrollWidth <= el.clientWidth));
        assert.equal(await backToInbox.getByText("Zpět", { exact: true }).isVisible(), header.width > 490);
        let edge = header.x;
        for (const action of [createFromEvidence, removeEvidence, backToInbox]) {
          assert.ok(await action.locator("svg").isVisible());
          const box = await action.boundingBox();
          assert.ok(box && box.x >= edge - 1 && box.x + box.width <= header.x + header.width + 1);
          assert.ok(box.y >= header.y - 1 && box.y + box.height <= header.y + header.height + 1);
          edge = box.x + box.width;
        }
      };
      const returnToInbox = async () => {
        await backToInbox.click();
        await inboxSearch.waitFor();
        assert.ok(await evidencePage.isHidden());
      };
      type RecognitionState = "pending" | "done" | "partial" | "manual" | "error";
      const checkRecognitionIcon = async (container: Locator, state: RecognitionState, kind?: string) => {
        const icon = container.locator(`[data-recognition-icon="${state}"]`);
        await icon.waitFor({ timeout: 8000 });
        assert.ok(await icon.getAttribute("aria-label"));
        if (!kind) return;
        const typeIcon = container.locator(`[data-document-icon="${kind}"]`);
        await typeIcon.waitFor();
        assert.ok(await typeIcon.getAttribute("aria-label"));
        const inline = await icon.evaluate((status) => {
          const label = status.previousElementSibling;
          if (!label?.textContent?.trim() || !status.parentElement?.matches("[data-document-title]")) return false;
          const area = status.closest(".entry, [data-document-header]")!;
          const leading = area.querySelector("[data-document-icon]")!.getBoundingClientRect();
          const text = label.getBoundingClientRect();
          const badge = status.getBoundingClientRect();
          const center = badge.y + badge.height / 2;
          return leading.right <= text.left && text.right <= badge.left + 1 && text.top <= center && center <= text.bottom;
        });
        assert.ok(inline, `Recognition icon must follow the ${kind} title on the same line`);
      };
      const checkRecognition = async (state: RecognitionState, kind?: string) => {
        await checkRecognitionIcon(evidenceHeader, state, kind);
        assert.equal(await evidenceBody.getAttribute("data-recognition"), state);
        assert.equal(await evidencePage.getByText(/^Původní údaje z /).count(), 0);
      };
      const checkRowRecognition = async (entry: Locator, state: RecognitionState, kind?: string) => {
        await checkRecognitionIcon(entry, state, kind);
        assert.equal(await entry.getAttribute("data-recognition"), state);
      };
      const evidenceNumber = evidenceForm.locator("input[name=number]");
      const evidenceKind = evidenceForm.getByRole("combobox", { name: /^Typ dokumentu\b/ });
      const kindInput = evidenceForm.locator("input[name=kind]");
      const chooseEvidenceKind = async (kind: string) => {
        await evidenceKind.click();
        const menu = page.getByRole("listbox");
        const option = menu.locator(`[role=option][data-value="${kind}"]`);
        await option.waitFor();
        if (kind === "other") {
          assert.equal(await menu.locator('[data-value="unknown"]').innerText(), "Typ neurčen");
          assert.equal(await option.innerText(), "Jiný přijatý doklad");
          assert.equal(await menu.locator("[role=option]:not(:has(svg))").count(), 0);
          const colors = await menu.locator("[role=option] svg").evaluateAll((icons) =>
            icons.map((icon) => getComputedStyle(icon).color),
          );
          assert.deepEqual([...new Set(colors)], ["rgb(117, 117, 117)"]);
          if (process.env.OA_PREVIEW)
            await page.screenshot({ path: ".data/inbox-types.png", animations: "disabled" });
        }
        await option.click();
        await menu.waitFor({ state: "hidden" });
        assert.equal(await kindInput.inputValue(), kind);
      };
      const evidenceAmount = evidenceForm.locator("[name=amount]");
      const evidenceAccount = evidenceForm.locator("[name=bankAccount]");
      const evidenceCurrency = evidenceForm.locator("[name=currency]");
      const createInvoice = evidencePage.getByRole("button", { name: "Založit fakturu", exact: true });
      const linksHeading = evidencePage.getByRole("heading", { name: "Vazby", exact: true, level: 3 });
      const assignInvoice = evidencePage.getByRole("button", { name: "Přiřadit k faktuře", exact: true });
      const createOrder = evidencePage.getByRole("link", { name: "Založit objednávku", exact: true });
      const assignOrder = evidencePage.getByRole("button", { name: "Přiřadit k objednávce", exact: true });
      await checkRowRecognition(pendingRow.detail, "pending");
      await pendingRow.detail.click();
      await checkEvidencePage();
      await checkRecognition("pending");
      await checkEvidenceActions(true);
      const viewport = page.viewportSize()!;
      assert.match(new URL(page.url()).pathname, /\/inbox\/[^/]+$/);
      assert.ok(await evidenceNumber.isDisabled());
      assert.ok(await evidenceKind.isDisabled());
      const offlineRecognizer = createRecognizer({});
      assert.equal(await runRecognition(db, offlineRecognizer, subject), true);
      const checkISDOC = async () => {
        await checkRecognition("done", "invoice");
        assert.ok(await evidenceNumber.isEnabled());
        assert.equal(await evidenceNumber.inputValue(), "IS-7826");
        assert.equal(await kindInput.inputValue(), "invoice");
        assert.equal(await evidenceAmount.inputValue(), "1290.00");
        assert.ok(await evidenceAccount.isVisible());
        assert.equal(await evidenceAccount.inputValue(), "000019-2000145399/0800");
        assert.equal(await evidenceForm.locator("[name=variableSymbol]").inputValue(), "007826");
        assert.equal(await evidenceCurrency.inputValue(), "CZK");
        await checkIdleActions();
        assert.equal(await evidencePage.getByText("Doplnit prázdná pole").count(), 0);
      };
      await checkISDOC();
      await returnToInbox();
      await checkRowRecognition(pendingRow.detail, "done", "invoice");
      await pendingRow.detail.click();
      await evidenceHeading.waitFor();
      await page.reload();
      await checkISDOC();
      await preview("recognized");
      await checkEvidenceActions(false);
      assert.ok(await assignInvoice.isVisible());
      assert.ok(await assignOrder.isHidden());
      const invoiceSource = new URL(page.url());
      const [isdocDownload] = await Promise.all([
        page.waitForEvent("download"),
        evidencePage.getByRole("button", { name: "rozpoznani.isdoc", exact: true }).click(),
      ]);
      assert.equal(isdocDownload.suggestedFilename(), "rozpoznani.isdoc");
      assert.equal(await isdocDownload.failure(), null);
      assert.equal(page.url(), invoiceSource.href);
      const sourceId = invoiceSource.pathname.split("/").at(-1)!;
      await createInvoice.click();
      const receivedInvoice = page.getByRole("link", { name: "Přijatá faktura", exact: true });
      const invoiceUrl = new URL(dashboard + "/invoices/received/new?type=invoice&evidence=" + sourceId);
      assert.equal(await receivedInvoice.getAttribute("href"), invoiceUrl.pathname + invoiceUrl.search);
      await receivedInvoice.click();
      await page.waitForURL(invoiceUrl.href);
      await wait("[data-document-editor]");
      assert.equal(await page.locator('[data-document-editor] input[name="document"]').inputValue(), "IS-7826");
      assert.equal(await page.locator('[data-document-editor] input[name="bankAccount"]').inputValue(), "000019-2000145399/0800");
      await preview("inbox-new-invoice");
      await page.goto(invoiceSource.href);
      await checkISDOC();
      await createInvoice.click();
      await evidencePage.getByRole("link", { name: "Vydaná faktura", exact: true }).click();
      await wait("[data-document-editor]");
      assert.equal(await page.locator('[data-document-editor] input[name="bankAccount"]').inputValue(), "");
      await page.goto(invoiceSource.href);
      await checkISDOC();
      const discardDialog = page.getByRole("dialog", { name: "Zahodit neuložené změny?" });
      await chooseEvidenceKind("order");
      await checkEditingActions();
      assert.ok(await linksHeading.isHidden());
      await cancelEvidence.click();
      await discardDialog.getByRole("button", { name: "Zahodit změny", exact: true }).click();
      await discardDialog.waitFor({ state: "hidden" });
      await checkISDOC();
      await checkEvidenceActions(false);
      assert.ok(await createInvoice.isEnabled());
      assert.ok(await assignOrder.isHidden());
      await evidenceNumber.fill("Ručně zadáno");
      await evidenceAccount.fill("123/0100");
      await checkEditingActions();
      assert.ok(await createInvoice.isDisabled());
      assert.ok(await assignInvoice.isDisabled());
      await backToInbox.click();
      await discardDialog.getByRole("button", { name: "Pokračovat v úpravách" }).click();
      await discardDialog.waitFor({ state: "hidden" });
      assert.equal(await evidenceNumber.inputValue(), "Ručně zadáno");
      await chooseEvidenceKind("order");
      assert.ok(await evidenceAccount.isHidden());
      assert.equal(await evidenceAccount.inputValue(), "123/0100");
      assert.ok(await linksHeading.isHidden());
      await evidenceAmount.clear();
      await saveEvidence.click();
      await checkRecognition("manual", "order");
      await checkEvidenceActions(false);
      assert.ok(await createOrder.isEnabled());
      assert.match(await evidenceHeading.innerText(), /Ručně zadáno/);
      await page.reload();
      await checkRecognition("manual");
      assert.equal(await evidenceNumber.inputValue(), "Ručně zadáno");
      assert.equal(await kindInput.inputValue(), "order");
      assert.equal(await evidenceAmount.inputValue(), "");
      assert.equal(await evidenceAccount.inputValue(), "123/0100");
      assert.equal(await evidenceCurrency.inputValue(), "CZK");
      await evidenceNumber.press("Escape");
      assert.ok(await evidenceHeading.isVisible());
      await returnToInbox();
      await page.waitForURL(dashboard + "/inbox");
      await wait(".entry[data-status=pending]:has-text('Ručně zadáno')");
      await checkRowRecognition(pendingRow.detail, "manual", "order");
      await page.locator('a[href$="?status=sorted"]').first().click();
      await wait('a[href$="?status=sorted"][aria-pressed=true]');
      assert.equal(await page.locator(".entry").count(), 0);
      await page.locator('a[href$="?status=pending"]').first().click();
      await wait(".entry:has-text('Ručně zadáno')");
      await page.getByRole("link", { name: /Všechny/ }).click();
      await wait('a[href$="/inbox"][aria-pressed=true]');
      const [chooser] = await Promise.all([page.waitForEvent("filechooser"), dropZone.click()]);
      assert.ok(chooser.isMultiple());
      const disposableFile = "omylem.txt";
      await chooser.setFiles([
        { name: "objednavka.pdf", mimeType: "application/pdf", buffer: Buffer.from("scan") },
        { name: "priloha.txt", mimeType: "text/plain", buffer: Buffer.from("poznámka") },
        { name: disposableFile, mimeType: "text/plain", buffer: Buffer.from("omyl") },
      ]);
      await wait(".entry:has-text('priloha.txt')");
      const disposable = evidenceRow(disposableFile);
      await disposable.detail.waitFor();
      for (let i = 0; i < 3; i++) assert.equal(await runRecognition(db, offlineRecognizer, subject), true);
      await disposable.detail.click();
      await checkRecognition("error");
      const sourceUrl = page.url();
      const removeDialog = page.getByRole("dialog", { name: "Odstranit podklad?" });
      await returnToInbox();
      await disposable.detail.waitFor();
      await page.setViewportSize({ width: 375, height: 812 });
      await disposable.row.scrollIntoViewIfNeeded();
      const rowBox = await disposable.row.boundingBox();
      assert.ok(rowBox && rowBox.x >= 0 && rowBox.x + rowBox.width <= page.viewportSize()!.width + 1);
      assert.ok(await disposable.row.evaluate((el) => el.scrollWidth <= el.clientWidth));
      let actionEdge = rowBox.x;
      for (const action of [disposable.task, disposable.remove]) {
        assert.ok(await action.isEnabled());
        assert.ok(await action.locator("svg").isVisible());
        const box = await action.boundingBox();
        assert.ok(box && box.x >= actionEdge - 1 && box.x + box.width <= rowBox.x + rowBox.width + 1);
        actionEdge = box.x + box.width;
      }
      if (process.env.OA_PREVIEW) await page.screenshot({ path: ".data/inbox-actions-mobile.png" });
      const taskFromRow = dashboard + "/task?source=" + new URL(sourceUrl).pathname.split("/").at(-1);
      await disposable.task.click();
      await page.waitForURL(taskFromRow);
      const selectedSources = page.locator('[data-view=task] form ul[aria-label="Přílohy"] li strong');
      await selectedSources.filter({ hasText: disposableFile }).waitFor();
      assert.deepEqual(await selectedSources.allTextContents(), [disposableFile]);
      await page.goBack();
      await page.waitForURL(dashboard + "/inbox");
      await page.setViewportSize(viewport);
      await disposable.remove.click();
      await removeDialog.getByRole("button", { name: "Zrušit", exact: true }).click();
      await removeDialog.waitFor({ state: "hidden" });
      assert.equal(page.url(), dashboard + "/inbox");
      assert.ok(await evidencePage.isHidden());
      await disposable.remove.click();
      await removeDialog.getByRole("button", { name: "Odstranit", exact: true }).click();
      await removeDialog.waitFor({ state: "hidden" });
      await main.waitFor();
      await disposable.row.waitFor({ state: "detached" });
      assert.equal(page.url(), dashboard + "/inbox");
      assert.ok(await evidencePage.isHidden());
      await page.goto(sourceUrl);
      await evidencePage.locator('[data-event="review"]').filter({ hasText: "Podklad odstraněn" }).waitFor();
      assert.equal(await evidencePage.getByRole("button", { name: disposableFile }).count(), 0);
      await returnToInbox();
      const orderEntry = evidenceRow("objednavka.pdf").detail;
      await checkRowRecognition(orderEntry, "error");
      await orderEntry.click();
      await checkRecognition("error");
      assert.equal(await kindInput.inputValue(), "unknown");
      assert.equal(await evidenceKind.innerText(), "Typ neurčen");
      assert.ok(await linksHeading.isHidden());
      await chooseEvidenceKind("other");
      assert.equal(await evidenceKind.innerText(), "Jiný přijatý doklad");
      assert.ok(await linksHeading.isHidden());
      await chooseEvidenceKind("order");
      await evidenceNumber.fill("OBJ-26-01");
      await fill("date", "nečitelné");
      const accordion = (name: RegExp) => {
        const root = evidencePage.locator(".MuiAccordion-root").filter({ has: page.getByRole("button", { name }) });
        const summary = root.getByRole("button", { name });
        const details = root.locator('[role="region"] .MuiAccordionDetails-root');
        const check = async (expanded: boolean) => {
          await root.locator(expanded ? ".MuiCollapse-entered" : ".MuiCollapse-hidden").waitFor({ state: "attached" });
          assert.equal(await summary.getAttribute("aria-expanded"), String(expanded));
          assert.equal(await details.isVisible(), expanded);
          const outlined = await root.evaluate((el) => {
            const s = getComputedStyle(el);
            return [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].every(
              (width) => parseFloat(width) > 0,
            );
          });
          assert.ok(outlined, "The border must enclose the entire accordion");
        };
        const contentBounds = async () => {
          const box = await details.evaluate((el) => {
            const rect = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            const padding = [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].map(parseFloat);
            const [top, right, bottom, left] = padding;
            return {
              left: rect.left + left,
              right: rect.right - right,
              top: rect.top + top,
              bottom: rect.bottom - bottom,
              inset: Math.min(...padding),
            };
          });
          assert.ok(box.inset >= 10, "Accordion contents must be inset from each edge");
          return box;
        };
        const toggle = async (expanded: boolean) => {
          await summary.evaluate((button) => button.scrollIntoView({ block: "center" }));
          await summary.click();
          await check(expanded);
        };
        return { details, check, toggle, contentBounds };
      };
      const linePanel = accordion(/^Položky/);
      const extraPanel = accordion(/^Další údaje/);
      const checkCollapsedPanels = async () => {
        await extraPanel.check(false);
        await linePanel.check(false);
      };
      const lineSection = linePanel.details;
      const addItem = lineSection.getByRole("button", { name: "Přidat položku", exact: true });
      const lineDescription = (index: number) => lineSection.locator(`[name="lines.${index}.description"]`);
      const checkAddButton = async () => {
        const addBox = await addItem.boundingBox();
        const bounds = await linePanel.contentBounds();
        assert.ok(addBox && Math.abs(addBox.x + addBox.width - bounds.right) <= 1);
        assert.ok(Math.abs(addBox.y + addBox.height - bounds.bottom) <= 1);
        if (page.viewportSize()!.width <= 480) assert.ok(Math.abs(addBox.x - bounds.left) <= 1);
      };
      await checkCollapsedPanels();
      await linePanel.toggle(true);
      await checkAddButton();
      await addItem.click();
      await lineDescription(0).fill("Ruční položka");
      const codeField = evidenceForm.locator('[name="lines.0.productCode"]');
      await codeField.fill("x".repeat(201));
      await codeField.blur();
      await lineSection.getByRole("alert").filter({ hasText: "Zadaný text je příliš dlouhý" }).waitFor();
      await codeField.clear();
      await lineSection.getByRole("alert").waitFor({ state: "hidden" });
      const checkExtraInset = async () => {
        const bounds = await extraPanel.contentBounds();
        const fields = await extraPanel.details.locator(".MuiTextField-root").evaluateAll((nodes) =>
          nodes.map((node) => node.getBoundingClientRect().toJSON()),
        );
        assert.ok(fields.length > 0);
        for (const field of fields) {
          assert.ok(field.left >= bounds.left - 1 && field.right <= bounds.right + 1);
          assert.ok(field.top >= bounds.top - 1 && field.bottom <= bounds.bottom + 1);
        }
      };
      await extraPanel.check(false);
      await extraPanel.toggle(true);
      await checkExtraInset();
      const customerCode = extraPanel.details.locator("input[name=customerCode]");
      await customerCode.fill("x".repeat(201));
      await extraPanel.toggle(false);
      await saveEvidence.click();
      await extraPanel.check(true);
      await customerCode.and(page.locator('[aria-invalid="true"]:focus')).waitFor();
      const codeError = extraPanel.details.getByText("Zadaný text je příliš dlouhý", { exact: true });
      await codeError.waitFor();
      await customerCode.clear();
      await codeError.waitFor({ state: "hidden" });
      await saveEvidence.click();
      await checkRecognition("manual");
      assert.equal(await lineDescription(0).inputValue(), "Ruční položka");
      assert.match(await evidenceHeading.innerText(), /OBJ-26-01/);
      const historyHeading = evidencePage.getByRole("heading", { name: "Historie", exact: true, level: 3 });
      const historyList = evidencePage.locator('ol[aria-label="Historie podkladu"]');
      const historyRows = historyList.locator(":scope > li");
      await historyHeading.waitFor();
      await historyList.locator('[data-event="upload"]').filter({ hasText: "Nahrání originálu" }).waitFor();
      assert.equal(await evidencePage.getByRole("button", { name: /^Historie/ }).count(), 0);
      const historyLayout = await historyList.evaluate((list) => {
        const section = list.closest("section");
        const heading = section?.querySelector("h3");
        const links = Array.from(list.closest(".detail")!.querySelectorAll("h3")).find((h) =>
          h.textContent === "Vazby",
        );
        const linksSection = links?.closest("section");
        if (!section || !heading || !links || !linksSection) return false;
        return (
          !section.closest(".MuiAccordion-root, details") &&
          !section.querySelector("form, textarea, [contenteditable=true]") &&
          getComputedStyle(heading).font === getComputedStyle(links).font
        );
      });
      assert.ok(historyLayout, "History must be a read-only section with the same heading style as Vazby");
      assert.equal(await evidencePage.getByRole("button", { name: "Archivovat" }).count(), 0);
      await returnToInbox();
      await orderEntry.filter({ hasText: "OBJ-26-01" }).waitFor();
      await checkRowRecognition(orderEntry, "manual", "order");
      await checkInboxLayout("inbox");
      await dropZone.drop({
        files: { name: "potvrzeni.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF") },
      });
      await main.locator(".entry:has-text('potvrzeni.pdf')").click();
      await checkRecognition("pending");
      assert.ok(await evidenceNumber.isDisabled());
      assert.ok(await evidenceKind.isDisabled());
      assert.equal(await historyList.locator('[data-event="recognition"]').count(), 0);
      const recognizedOrder = await runRecognition(
        db,
        async () => {
          const kind = "order-confirmation" as const;
          const data = {
            kind,
            number: "AB-0041",
            sellerName: "Papier GmbH",
            seller: "DE123456789",
            buyer: "CZ11111111",
            customerCode: "P-100",
            amount: "410.00",
            currency: "EUR",
            lines: Array.from({ length: 41 }, (_, i) => ({
              description: "Obálka " + (i + 1),
              quantity: "2",
              unitNet: "5.00",
              amount: "10.00",
            })),
          };
          return compareRecognition(data, data);
        },
        subject,
      );
      assert.equal(recognizedOrder, true);
      await checkRecognition("done", "order-confirmation");
      const confirmationUrl = page.url();
      const [pdfTab] = await Promise.all([
        context.waitForEvent("page", { timeout: 4500 }),
        evidencePage.getByRole("button", { name: "potvrzeni.pdf", exact: true }).click(),
      ]);
      try {
        await pdfTab.waitForURL(/^blob:/, { waitUntil: "commit", timeout: 4500 });
        assert.equal(new URL(pdfTab.url()).origin, origin);
        assert.equal(await pdfTab.evaluate(() => document.contentType), "application/pdf");
      } finally {
        await pdfTab.close();
      }
      assert.equal(page.url(), confirmationUrl);
      assert.ok(await evidenceHeading.isVisible());
      assert.ok(await createOrder.isEnabled());
      assert.ok(await assignOrder.isVisible());
      assert.ok(await assignInvoice.isHidden());
      await checkCollapsedPanels();
      assert.equal(await evidencePage.getByText("Žádný odpovídající záznam k přiřazení").count(), 0);
      await extraPanel.toggle(true);
      const checkDetailLayout = async () => {
        await checkHeaderActions();
        await extraPanel.check(true);
        assert.equal(await customerCode.inputValue(), "P-100");
        await checkExtraInset();
        const file = evidencePage.getByRole("button", { name: "potvrzeni.pdf", exact: true });
        const [fileBox, kindBox, formBox, linksBox, historyBox] = await Promise.all(
          [file, evidenceKind, evidenceForm, linksHeading, historyHeading].map((element) => element.boundingBox()),
        );
        assert.ok(fileBox && kindBox && formBox && linksBox && historyBox);
        assert.ok(fileBox.y + fileBox.height <= kindBox.y + 1);
        assert.ok(Math.abs(fileBox.x - formBox.x) <= 1 && Math.abs(fileBox.width - formBox.width) <= 2);
        assert.ok(Math.abs(kindBox.x - formBox.x) <= 1 && Math.abs(kindBox.width - formBox.width) <= 2);
        assert.ok(linksBox.y >= formBox.y + formBox.height - 1);
        assert.ok(linksBox.y + linksBox.height <= historyBox.y);
        assert.ok(Math.abs(formBox.x - linksBox.x) <= 1 && Math.abs(formBox.x - historyBox.x) <= 1);
        assert.ok(await evidenceBody.evaluate((el) => el.scrollWidth <= el.clientWidth));
        assert.ok(await evidenceKind.locator("svg").first().isVisible());
        assert.equal(await evidenceKind.locator("svg").first().evaluate((el) => getComputedStyle(el).color), "rgb(117, 117, 117)");
      };
      await checkDetailLayout();
      assert.equal(await evidenceNumber.inputValue(), "AB-0041");
      assert.equal(await kindInput.inputValue(), "order-confirmation");
      assert.equal(await evidenceCurrency.inputValue(), "EUR");
      assert.equal(await evidenceForm.locator("[name=sellerVatId]").inputValue(), "DE123456789");
      assert.equal(await evidenceForm.locator("[name=buyerVatId]").inputValue(), "CZ11111111");
      assert.equal(await evidenceForm.locator("[name=seller]").inputValue(), "");
      assert.equal(await evidenceForm.locator("[name=buyer]").inputValue(), "");
      const lineDescriptions = lineSection.locator('[name^="lines."][name$=".description"]');
      await linePanel.toggle(true);
      await lineDescription(40).waitFor({ state: "visible" });
      assert.equal(await lineDescriptions.count(), 41);
      assert.equal(await lineDescription(0).inputValue(), "Obálka 1");
      assert.equal(await lineDescription(40).inputValue(), "Obálka 41");
      const items = lineSection.locator(".items");
      const showItems = async () => {
        await checkAddButton();
        await items.evaluate((el) => {
          el.scrollTop = 0;
          el.scrollIntoView({ block: "center" });
        });
        const tableBox = await items.boundingBox();
        const addBox = await addItem.boundingBox();
        assert.ok(tableBox && addBox && tableBox.y + tableBox.height <= addBox.y + 1);
        const layout = await items.evaluate((el) => {
          const overflow = Array.from(el.querySelectorAll("tbody tr:first-child input")).filter((field) => {
            const box = field.getBoundingClientRect();
            const cell = field.parentElement!.getBoundingClientRect();
            return box.left < cell.left - 1 || box.right > cell.right + 1;
          });
          return {
            horizontalScroll: el.scrollWidth - el.clientWidth,
            overlappingFields: overflow.map((field) => field.getAttribute("name")),
          };
        });
        assert.deepEqual(layout, { horizontalScroll: 0, overlappingFields: [] });
      };
      await showItems();
      const headerCoversDelete = await items.evaluate((el) => {
        const button = el.querySelector("tbody button")!;
        const header = el.querySelector("th.action")!;
        const start = button.getBoundingClientRect();
        const target = header.getBoundingClientRect();
        el.scrollTop += start.y + start.height / 2 - (target.y + target.height / 2);
        const { x, y, width, height } = button.getBoundingClientRect();
        const hit = document.elementFromPoint(x + width / 2, y + height / 2);
        el.scrollTop = 0;
        return hit === header;
      });
      assert.ok(headerCoversDelete, "The sticky header must cover delete buttons scrolled behind it");
      if (process.env.OA_PREVIEW) await page.screenshot({ path: ".data/confirmation-lines.png" });
      await page.setViewportSize({ width: 375, height: 812 });
      await page.locator('[aria-label="Menu"]').waitFor();
      await checkDetailLayout();
      await showItems();
      const mobileDetail = await evidencePage.boundingBox();
      assert.ok(mobileDetail && mobileDetail.x >= 0 && mobileDetail.x + mobileDetail.width <= 376);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      if (process.env.OA_PREVIEW) await page.screenshot({ path: ".data/confirmation-lines-mobile.png" });
      await page.setViewportSize(viewport);
      await lineDescription(40).fill("Obálka C4");
      await linePanel.toggle(false);
      assert.ok(await items.isHidden());
      assert.ok(await addItem.isHidden());
      assert.equal(await lineDescriptions.count(), 41);
      await checkEditingActions();
      await preview("inbox-collapsed");
      await linePanel.toggle(true);
      assert.ok(await lineDescription(40).isVisible());
      assert.equal(await lineDescription(40).inputValue(), "Obálka C4");
      await showItems();
      await evidenceForm.getByRole("button", { name: "Odstranit položku 1", exact: true }).click();
      assert.equal(await lineDescriptions.count(), 40);
      assert.equal(await lineDescription(0).inputValue(), "Obálka 2");
      assert.equal(await lineDescription(39).inputValue(), "Obálka C4");
      await addItem.click();
      assert.equal(await lineDescription(40).inputValue(), "");
      assert.equal(await lineSection.getByText("U každé položky vyplňte popis").count(), 0);
      await lineDescription(39).fill("   ");
      await linePanel.toggle(false);
      assert.ok(await items.isHidden());
      await saveEvidence.click();
      await linePanel.check(true);
      const lineErrors = lineSection.getByRole("alert").filter({ hasText: /^Pole je povinné$/ });
      await lineErrors.nth(1).waitFor();
      assert.ok(await items.isVisible());
      await lineDescription(39).and(page.locator('[aria-invalid="true"]:focus')).waitFor();
      assert.equal(await lineDescription(40).getAttribute("aria-invalid"), "true");
      assert.equal(await evidenceBody.getAttribute("data-recognition"), "done");
      await lineDescription(39).fill("Obálka C4");
      await lineErrors.nth(1).waitFor({ state: "hidden" });
      assert.notEqual(await lineDescription(39).getAttribute("aria-invalid"), "true");
      assert.equal(await lineErrors.count(), 1);
      if (process.env.OA_PREVIEW) {
        await lineErrors.scrollIntoViewIfNeeded();
        await page.screenshot({ path: ".data/inbox-line-error.png" });
      }
      await lineDescription(40).fill("Doprava");
      await lineErrors.waitFor({ state: "hidden" });
      assert.notEqual(await lineDescription(40).getAttribute("aria-invalid"), "true");
      await evidenceForm.locator('[name="lines.40.amount"]').fill("10.00");
      const checkBottomActions = async () => {
        await checkEditingActions();
        await editActions.evaluate((el) => el.scrollIntoView({ block: "center" }));
        const [lines, actions, form, links] = await Promise.all(
          [lineSection, editActions, evidenceForm, linksHeading].map((element) => element.boundingBox()),
        );
        assert.ok(lines && actions && form && links);
        assert.ok(lines.y + lines.height <= actions.y + 1);
        assert.ok(actions.y + actions.height <= form.y + form.height + 1);
        assert.ok(form.y + form.height <= links.y + 1);
        assert.ok(await editActions.evaluate((el) => {
          for (let node: Element | null = el; node && node.tagName !== "FORM"; node = node.parentElement) {
            if (["sticky", "fixed", "absolute"].includes(getComputedStyle(node).position)) return false;
          }
          return el.scrollWidth <= el.clientWidth;
        }));
      };
      await checkBottomActions();
      await preview("inbox-dirty");
      await page.setViewportSize({ width: 375, height: 812 });
      await page.locator('[aria-label="Menu"]').waitFor();
      await checkBottomActions();
      await page.setViewportSize(viewport);
      await linePanel.toggle(false);
      assert.ok(await items.isHidden());
      await saveEvidence.click();
      await checkRecognition("manual");
      await page.reload();
      await checkRecognition("manual");
      await checkCollapsedPanels();
      await extraPanel.toggle(true);
      assert.equal(await customerCode.inputValue(), "P-100");
      await linePanel.toggle(true);
      await lineDescription(40).waitFor({ state: "visible" });
      assert.equal(await lineDescriptions.count(), 41);
      assert.equal(await lineDescription(0).inputValue(), "Obálka 2");
      assert.equal(await lineDescription(39).inputValue(), "Obálka C4");
      assert.equal(await lineDescription(40).inputValue(), "Doprava");
      assert.equal(await evidenceForm.locator('[name="lines.40.amount"]').inputValue(), "10.00");
      await historyHeading.waitFor();
      await historyRows.nth(2).waitFor();
      assert.equal(await historyRows.count(), 3);
      const correction = historyList.locator('[data-event="correct"]');
      await correction.filter({ hasText: "Eva Nová" }).waitFor();
      assert.match(await correction.innerText(), /Oprava údajů/);
      assert.match(await historyList.locator('[data-event="recognition"]').innerText(), /AI/);
      assert.match(await historyList.locator('[data-event="upload"]').innerText(), /Eva Nová/);
      const timeline = await historyRows.evaluateAll((rows) =>
        rows.map((row) => ({
          event: row.getAttribute("data-event"),
          time: Date.parse(row.querySelector("time")!.dateTime),
          marker: !!row.querySelector(".marker")?.getBoundingClientRect().width,
          connector: getComputedStyle(row, "::before").content !== "none",
        })),
      );
      assert.deepEqual(timeline.map((entry) => entry.event), ["correct", "recognition", "upload"]);
      assert.ok(
        timeline.every(({ marker, time }, i) => marker && Number.isFinite(time) && (!i || timeline[i - 1].time >= time)),
      );
      assert.deepEqual(timeline.map((entry) => entry.connector), [true, true, false]);
      for (const size of [viewport, { width: 375, height: 812 }]) {
        await page.setViewportSize(size);
        await historyList.evaluate((list) => list.scrollIntoView({ block: "center" }));
        const fits = await historyList.evaluate((list) => {
          const box = list.getBoundingClientRect();
          return box.left >= 0 && box.right <= innerWidth && list.scrollWidth <= list.clientWidth;
        });
        assert.ok(fits, "The document history must fit the detail page without horizontal scrolling");
        if (process.env.OA_PREVIEW) {
          const suffix = size.width === 375 ? "-mobile" : "";
          await page.screenshot({ path: ".data/inbox-history" + suffix + ".png" });
        }
      }
      await page.setViewportSize(viewport);
      await returnToInbox();
      await checkRowRecognition(evidenceRow("potvrzeni.pdf").detail, "manual", "order-confirmation");
      await dropZone.drop({
        files: { name: "kontrola.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%review\n%%EOF") },
      });
      await evidenceRow("kontrola.pdf").detail.click();
      await checkRecognition("pending");
      const common = { kind: "invoice" as const, number: "FV-365", currency: "CZK" };
      await runRecognition(db, async () => compareRecognition(
        {
          ...common, amount: "120.00", customerCode: "P-101",
          lines: [{ description: "Navíc" }, { description: "Sešit", quantity: "2", unitNet: "60" }],
        },
        { ...common, amount: "180.00", lines: [{ description: "Sešit", quantity: "3" }] },
      ), subject);
      await checkRecognition("partial", "invoice");
      assert.ok(await linksHeading.isHidden());
      const warning = (name: string) => evidenceForm.locator(`[data-uncertainty="${name}"]`);
      const reviewDialog = page.getByRole("dialog");
      const reviewValue = reviewDialog.getByRole("textbox", { name: "Výsledná hodnota" });
      const applyReading = reviewDialog.getByRole("button", { name: "Použít", exact: true });
      const confirmBlank = async (name: string) => {
        await warning(name).click();
        if (name !== "kind") await reviewDialog.getByRole("radio", { name: /Prázdné/ }).check();
        await applyReading.click();
        await warning(name).waitFor({ state: "detached" });
      };
      assert.equal(await evidenceNumber.inputValue(), common.number);
      assert.equal(await evidenceAmount.inputValue(), "");
      assert.equal(await evidenceForm.locator("[data-uncertainty]").count(), 5);
      await preview("inbox-review");
      assert.equal(await evidenceAmount.isEditable(), false);
      await evidenceAmount.click();
      await reviewDialog.getByRole("radio", { name: /180\.00/ }).check();
      assert.equal(await reviewValue.inputValue(), "180.00");
      await applyReading.click();
      await warning("amount").waitFor({ state: "detached" });
      await evidenceAmount.clear();
      await warning("amount").click();
      await reviewDialog.getByRole("radio", { name: /180\.00/ }).check();
      await applyReading.click();
      await saveEvidence.click();
      await extraPanel.check(true);
      await confirmBlank("customerCode");
      await saveEvidence.click();
      await linePanel.check(true);
      await warning("lines.0.description").waitFor();
      await warning("lines.1.quantity").waitFor();
      await confirmBlank("lines.1.unitNet");
      await evidenceForm.getByRole("button", { name: "Odstranit položku 1", exact: true }).click();
      assert.equal(await lineDescription(0).inputValue(), "Sešit");
      await warning("lines.0.quantity").waitFor();
      const quantity = evidenceForm.locator('[name="lines.0.quantity"]');
      await quantity.click();
      await reviewValue.fill("4");
      await applyReading.click();
      assert.equal(await evidenceForm.locator("[data-uncertainty]").count(), 0);
      assert.ok(await linksHeading.isHidden());
      const savedReview = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/evidence"));
      await saveEvidence.click();
      const { action: correctionData } = (await savedReview).postDataJSON();
      assert.deepEqual(correctionData.changes, { amount: "180.00", customerCode: "" });
      assert.deepEqual(correctionData.removedLines, [0]);
      assert.deepEqual(correctionData.lineChanges, [{ index: 1, changes: { quantity: "4", unitNet: "" } }]);
      await checkRecognition("manual", "invoice");
      await linksHeading.waitFor();
      await page.reload();
      await checkRecognition("manual", "invoice");
      assert.equal(await evidenceAmount.inputValue(), "180.00");
      await linePanel.toggle(true);
      assert.equal(await lineDescriptions.count(), 1);
      assert.equal(await quantity.inputValue(), "4");
      const recognitionEvent = historyList.locator('[data-event="recognition"]');
      assert.match(await recognitionEvent.innerText(), /AI zpracování · Faktura/);
      assert.equal(await recognitionEvent.locator("details").count(), 0);
      await returnToInbox();
      // Confirming an empty field is a real correction even when the displayed data stays unchanged.
      await dropZone.drop({
        files: { name: "typ.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%kind\n%%EOF") },
      });
      await evidenceRow("typ.pdf").detail.click();
      await checkRecognition("pending");
      await runRecognition(db, async () => compareRecognition({ kind: "invoice" }, { kind: "receipt" }), subject);
      await checkRecognition("partial", "unknown");
      await page.setViewportSize({ width: 375, height: 812 });
      await confirmBlank("kind");
      await checkEditingActions();
      await saveEvidence.click();
      await checkRecognition("manual", "unknown");
      assert.ok(await linksHeading.isHidden());
      await page.setViewportSize(viewport);
      await returnToInbox();
      await page.locator("[data-page=orders]").click();
      await clickText("Nová objednávka");
      await fill("reference", "OBJ-26-01");
      await fill("buyer", "12345678");
      await fill("description1", "Papírové obaly");
      await fill("quantity1", "10");
      await fill("price1", "100");
      await clickText("Uložit záznam");
      await clickText("Potvrzení objednávky");
      await clickText("Vytvořit dokument");
      await wait(".sheet");
      await preview("confirmation");
      await page.emulateMedia({ media: "print" });
      assert.equal(await page.locator(".sheet").evaluate((el) => getComputedStyle(el).visibility), "visible");
      assert.equal(await avatar.evaluate((el) => getComputedStyle(el).visibility), "hidden");
      await page.emulateMedia({ media: "screen" });
      await page.locator(".detail section a:has-text('Objednávka OBJ-26-01')").first().click();
      await clickText("Zaznamenat dodání");
      await fill("reference", "DL-01");
      await fill("quantity0", "6");
      await clickText("Uložit záznam");
      await wait(".detail h2:has-text('DL-01')");
      await clickText("Zaznamenat plnění");
      await fill("reference", "P-01");
      await fill(
        "date",
        await page
          .evaluate(() => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Prague" }))
          .then((d) => (d.startsWith("2026-") ? d : "2026-12-31")),
      );
      await clickText("Uložit záznam");
      await wait(".detail h2:has-text('P-01')");
      const supplyUrl = page.url();
      await page.locator(".entry:has-text('OBJ-26-01')").click();
      await wait(".detail:has-text('Zbývá 4 z 10')");
      await preview("order");
      await page.locator("[data-page=inbox]").click();
      await page
        .locator(".entry:has-text('OBJ-26-01')")
        .filter({ hasText: /^Objednávka/ })
        .first()
        .click();
      await assignOrder.click();
      await evidencePage.getByLabel("Propojit s").selectOption({ index: 1 });
      await evidencePage.getByLabel("Odůvodnění návrhu").fill("Shoda čísla objednávky");
      await evidencePage.getByRole("button", { name: "Navrhnout propojení" }).click();
      await evidencePage.getByRole("button", { name: "Přijmout návrh" }).click();
      await wait(".detail:has-text('Odpojit')");
      await preview("inbox-linked");
      await chooseEvidenceKind("delivery-note");
      await evidencePage.getByText(/Před změnou typu odpojte vazbu .*OBJ-26-01/).waitFor();
      assert.ok(await saveEvidence.isDisabled());
      assert.ok(await linksHeading.isHidden());
      await chooseEvidenceKind("order");
      await checkIdleActions();
      await returnToInbox();
      await wait(".entry[data-status=sorted]:has-text('OBJ-26-01')");
      const tabStyle = (item: Locator) =>
        item.evaluate((el) => {
          const { height, fontSize, fontWeight, gap, paddingInline, boxShadow } = getComputedStyle(el);
          return { height, fontSize, fontWeight, gap, paddingInline, boxShadow };
        });
      const inboxTabStyle = await tabStyle(main.getByRole("link", { name: /^Všechny/ }));
      const assignedTab = main.getByRole("link", { name: /^Přiřazeno/ });
      const [searchBox, tabBox, typeBox] = await Promise.all(
        [inboxSearch, assignedTab, inboxType].map((control) => control.boundingBox()),
      );
      assert.ok(searchBox && tabBox && typeBox);
      assert.ok(searchBox.y + searchBox.height <= Math.min(tabBox.y, typeBox.y) + 1);
      assert.ok(tabBox.x + tabBox.width <= typeBox.x + 1);
      assert.ok(typeBox.y < tabBox.y + tabBox.height && tabBox.y < typeBox.y + typeBox.height);
      const chooseListFilter = async (control: Locator, name: string) => {
        await control.click();
        const menu = page.getByRole("listbox");
        await menu.getByRole("option", { name, exact: true }).click();
        if (control === inboxType) await page.keyboard.press("Escape");
        await menu.waitFor({ state: "hidden" });
      };
      assert.equal(await inboxType.innerText(), "Typ dokumentu");
      const linkedOrder = main.getByText("objednavka.pdf", { exact: true });
      const looseFile = main.getByText("priloha.txt", { exact: true });
      const confirmationFile = main.getByText("potvrzeni.pdf", { exact: true });
      await looseFile.waitFor();
      await inboxSearch.fill("OBJEDNAVKA.PDF");
      await looseFile.waitFor({ state: "hidden" });
      assert.ok(await linkedOrder.isVisible());
      await chooseListFilter(inboxType, "Typ neurčen");
      assert.equal(await inboxType.innerText(), "Typ neurčen");
      await linkedOrder.waitFor({ state: "hidden" });
      assert.ok(await looseFile.isHidden());
      await chooseListFilter(inboxType, "Objednávka");
      assert.equal(await inboxType.innerText(), "Typ dokumentu (2)");
      await linkedOrder.waitFor();
      await main.getByRole("link", { name: /^Nepřiřazeno/ }).click();
      await linkedOrder.waitFor({ state: "hidden" });
      assert.equal(await inboxSearch.inputValue(), "OBJEDNAVKA.PDF");
      assert.equal(await inboxType.innerText(), "Typ dokumentu (2)");
      assert.ok(await looseFile.isHidden());
      await assignedTab.click();
      await linkedOrder.waitFor();
      const filteredInboxUrl = page.url();
      await linkedOrder.click();
      await checkEvidencePage();
      assert.match(await evidenceHeading.innerText(), /OBJ-26-01/);
      await page.goBack();
      await page.waitForURL(filteredInboxUrl);
      await linkedOrder.waitFor();
      assert.equal(await assignedTab.getAttribute("aria-pressed"), "true");
      assert.equal(await inboxSearch.inputValue(), "OBJEDNAVKA.PDF");
      assert.equal(await inboxType.innerText(), "Typ dokumentu (2)");
      await inboxSearch.clear();
      assert.ok(await looseFile.isHidden());
      await main.getByRole("link", { name: /^Všechny/ }).click();
      await looseFile.waitFor();
      assert.ok(await linkedOrder.isVisible());
      assert.ok(await confirmationFile.isHidden());
      await chooseListFilter(inboxType, "Všechny typy");
      assert.equal(await inboxType.innerText(), "Typ dokumentu");
      await confirmationFile.waitFor();
      await page.locator("[data-page=documents]").click();
      const toolbar = page.locator('header[aria-label="Doklady"]');
      const checkDocuments = async (direction: "invoice" | "purchase") => {
        await toolbar.locator("[data-page=" + direction + "][aria-selected=true]").waitFor();
        assert.deepEqual(await toolbar.getByRole("tab").allTextContents(), ["Vydané", "Přijaté"]);
        assert.deepEqual(
          await toolbar
            .getByRole("group", { name: "Nový doklad" })
            .getByRole("link")
            .evaluateAll((links) => links.map((a) => [a.textContent?.trim(), (a as HTMLAnchorElement).href])),
          [
            ["Vydat", dashboard + "/invoices/issued/new"],
            ["Přijmout", dashboard + "/invoices/received/new"],
          ],
        );
        assert.equal(await page.getByRole("heading", { name: "Doklady", exact: true }).count(), 0);
      };
      await checkDocuments("invoice");
      const checkDocumentLayout = async () => {
        const viewport = page.viewportSize()!;
        // Wait for the responsive workspace drawer to replace the desktop sidebar.
        await page.locator(viewport.width <= drawerMaxWidth ? '[aria-label="Menu"]' : "[data-page=documents]").waitFor();
        const tabs = await toolbar
          .getByRole("tab")
          .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().width));
        const panel = await toolbar.boundingBox();
        const actions = toolbar.getByRole("group", { name: "Nový doklad" });
        const box = await actions.boundingBox();
        assert.ok(
          panel && Math.abs(tabs[0] - tabs[1]) < 1 && Math.abs(tabs[0] + tabs[1] + 8 - panel.width) < 2,
          JSON.stringify({ tabs, panel }),
        );
        assert.equal(await actions.evaluate((el) => getComputedStyle(el).position), "fixed");
        assert.ok(
          box &&
            box.width < 300 &&
            box.height <= 48 &&
            box.x >= panel.x &&
            box.x + box.width <= panel.x + panel.width &&
            box.y + box.height < viewport.height &&
            box.y > viewport.height - 110,
        );
        assert.ok(
          await actions
            .getByRole("link")
            .evaluateAll(
              (links) =>
                links[0].getBoundingClientRect().right <= links[1].getBoundingClientRect().left &&
                links.every((el) => el.clientWidth >= el.scrollWidth && el.clientHeight >= 44),
            ),
        );
      };
      await checkDocumentLayout();
      await page.setViewportSize({ width: 320, height: 680 });
      await checkDocumentLayout();
      await checkUserMenu();
      await page.getByRole("button", { name: "Menu", exact: true }).click();
      await switcher.waitFor();
      await checkSidebar();
      if (process.env.OA_PREVIEW) {
        await page.waitForTimeout(300);
        await page.screenshot({ path: ".data/workspace-drawer.png" });
      }
      await page.keyboard.press("Escape");
      await sidebar.waitFor({ state: "hidden" });
      await page.setViewportSize({ width: 1370, height: 875 });
      await preview("documents");
      await action("receive");
      await wait("[name=document]");
      await action("close");
      await checkDocuments("invoice");
      await page.goto(dashboard + "/documents?type=receipt");
      await page.waitForURL(dashboard + "/invoices/received?type=receipt");
      await checkDocuments("purchase");
      await action("issue");
      await wait("[name=documentKind]");
      assert.equal(await page.locator("[name=documentKind]").inputValue(), "invoice");
      await action("close");
      await checkDocuments("purchase");
      await page.locator("[data-page=settings]").click();
      await wait("[data-next=invoice]");
      const settingsNav = page.getByRole("navigation", { name: "Nastavení", exact: true });
      assert.deepEqual(await settingsNav.getByRole("heading").allTextContents(), ["Fakturace", "Obecné"]);
      assert.equal(await page.getByRole("button", { name: "Obnovit", exact: true }).count(), 0);
      const activeSection = settingsNav.locator('a[aria-current="page"]');
      assert.equal(await activeSection.innerText(), "Číselné řady");
      const settingsBox = await settingsNav.boundingBox();
      const seriesBox = await page.getByRole("table", { name: "Číselné řady" }).boundingBox();
      assert.ok(settingsBox && seriesBox && settingsBox.x + settingsBox.width <= seriesBox.x);
      await collapse.click();
      assert.equal(await settingsNav.getAttribute("data-collapsed"), "true");
      await expand.click();
      assert.equal(await settingsNav.getAttribute("data-collapsed"), "false");
      await page.setViewportSize({ width: drawerMaxWidth + 1, height: 812 });
      assert.ok(await settingsNav.isVisible() && await sidebar.isVisible());
      await settingsNav.getByText("Vztah k DPH").click();
      await page.waitForURL(dashboard + "/settings/vat");
      await page.getByRole("heading", { name: "Vztah k DPH" }).waitFor();
      assert.equal(await activeSection.innerText(), "Vztah k DPH");
      await page.setViewportSize({ width: 375, height: 812 });
      await workspaceHeader.getByRole("button", { name: "Menu", exact: true }).click();
      await settingsNav.waitFor();
      assert.ok(await settingsNav.evaluate((nav) => {
        const primary = document.getElementById("workspace-menu")!.getBoundingClientRect();
        const secondary = nav.getBoundingClientRect();
        return primary.right <= secondary.left && secondary.right <= window.innerWidth;
      }));
      if (process.env.OA_PREVIEW) {
        await page.waitForTimeout(300);
        await page.screenshot({ path: ".data/settings-drawer.png" });
      }
      await settingsNav.getByText("Údaje o zápisu").click();
      await page.waitForURL(dashboard + "/settings/registration");
      await page.getByRole("heading", { name: "Údaje o zápisu" }).waitFor();
      await settingsNav.waitFor({ state: "hidden" });
      await sidebar.waitFor({ state: "hidden" });
      await page.setViewportSize({ width: 1370, height: 875 });
      await settingsNav.getByText("Číselné řady").click();
      await page.locator("[data-next=issuedAdvance]").click();
      await fill("template", "{YY}01{N:5}");
      const templateField = page.locator("#series-form [name=template]");
      assert.equal(await templateField.getAttribute("aria-invalid"), "false");
      await action("save-documents");
      await page.locator('#series-form [name=template][aria-invalid="true"]').waitFor();
      await fill("template", "ZV{YY}/{N:5}");
      await fill("first", "23");
      await action("save-documents");
      await page.locator("#series-form").waitFor({ state: "detached" });
      assert.match(await page.locator("[data-next=issuedAdvance]").innerText(), /ZV26\/00023/);
      await page.locator("[data-next=invoice]").click();
      await fill("template", "FV{YY}-{N:5}");
      await preview("number-series");
      await action("save-documents");
      await page.locator("#series-form").waitFor({ state: "detached" });
      assert.equal(await page.locator("[data-page=settings]").innerText(), "Nastavení");
      await action("appearance");
      await page.waitForURL(dashboard + "/settings/documents/appearance");
      const builtinFrame = page.frameLocator("iframe[data-layout]");
      const article = builtinFrame.locator("article");
      await wait("[data-layout=classic]");
      await article.waitFor();
      assert.equal(await activeSection.innerText(), "Šablony dokumentů");
      const source = page.locator("select[name=previewSource]");
      await source.selectOption("exempt");
      await builtinFrame.getByText("Datum plnění", { exact: true }).waitFor();
      assert.doesNotMatch(await article.innerText(), /DPH 21/);
      await source.selectOption("many");
      const previewRows = builtinFrame.locator("tbody tr");
      await previewRows.nth(11).waitFor();
      assert.equal(await previewRows.count(), 12);
      await source.selectOption("long");
      await builtinFrame.getByText("Ateliér městské architektury").waitFor();
      await source.selectOption("standard");
      await builtinFrame.getByText("Modrá dílna s.r.o.").waitFor();
      await page.locator("[data-theme=modern]").click();
      await wait("[data-layout=modern]");
      await article.waitFor();
      await preview("appearance");
      await action("edit-sample");
      await fill("buyer", "Upravený odběratel");
      await fill("items.0.price", "1000");
      await page.locator("select[name=rate]").selectOption("12");
      await builtinFrame.locator("footer:has-text('4 480,00')").waitFor();
      await preview("sample-editor");
      await page.locator("[data-theme=classic]").click();
      await page.frameLocator("iframe[data-layout=classic]").getByText("Upravený odběratel").waitFor();
      await page.locator("[data-theme=modern]").click();
      await action("edit-sample");
      await action("save-theme");
      await wait("[data-action=save-theme]:disabled:not([aria-busy=true])");
      await page.reload();
      await wait("[data-layout=modern]");
      assert.doesNotMatch(await article.innerText(), /Upravený odběratel/);
      await page.locator("[data-page=overview]").click();
      await page.goto(origin + "/");
      await page.waitForURL(dashboard);
      await page.reload();
      await wait(".dashboard");
      await profileButton.waitFor();
      await page.locator("[data-page=documents]").click();
      await page.locator("[data-page=invoice]").click();
      await wait("table");
      const issued = page.url();
      assert.ok(issued.endsWith("/invoices/issued"));
      const loads = bookLoads;
      await action("issue");
      await page.waitForURL(issued + "/new");
      assert.equal(await page.locator("[name=number]").inputValue(), "FV26-00001");
      for (const [k, v] of Object.entries({
        number: "26/01",
        name: "Buyer",
        seat: "Brno",
        dic: "CZ12345678",
        description: "Services",
        unitNet: "100,00",
      }))
        await fill(k, v);
      await preview("new-document");
      await page.goBack({ waitUntil: "commit" });
      await action("continue");
      await page.waitForURL(issued + "/new");
      assert.equal(await page.locator("[name=name]").inputValue(), "Buyer");
      await submit();
      await hide();
      const invoice = issued + "/26%2F01";
      await page.waitForURL(invoice);
      await action("preview");
      await wait("[data-layout=modern]");
      await builtinFrame.getByText("Buyer", { exact: true }).waitFor();
      await preview("invoice-layout");
      assert.match(await article.innerText(), /26\/01/);
      await page.getByRole("button", { name: "Zavřít náhled" }).click();
      await hide();
      const table = await page.locator(".register table").elementHandle();
      await page.locator('[data-tab="1"]').click();
      await page.waitForURL(invoice + "/items");
      await page.locator('[data-tab="2"]').click();
      await page.waitForURL(invoice + "/postings");
      await page.goBack();
      await page.waitForURL(invoice + "/items");
      await page.goForward();
      await page.waitForURL(invoice + "/postings");
      assert.ok(await table!.evaluate((el) => el.isConnected));
      assert.equal(bookLoads, loads);
      await page.reload();
      await wait('[data-tab="2"][aria-selected="true"]');
      await page.locator('[data-tab="0"]').click();
      await action("pay");
      await fill("reference", "B1");
      await fill("amount", "21");
      await submit();
      await hide();
      assert.match(await page.locator(".balance").innerText(), /100,00/);
      await page.locator("[data-page=purchase]").click();
      await action("receive");
      await page
        .locator('input[accept*="pdf"]')
        .setInputFiles({ name: "doklad.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF") });
      await action("create-partner");
      await page.locator('#contact-editor input[name="name"]').fill("Supplier");
      await page.locator('#contact-editor input[name="seat"]').fill("Brno");
      await page.locator('#contact-editor input[name="dic"]').fill("CZ12345678");
      await preview("inline-contact");
      await page.getByRole("button", { name: "Vytvořit kontakt" }).click();
      await page.locator("#contact-editor").waitFor({ state: "hidden" });
      assert.equal(await page.locator("input[name=name]").inputValue(), "Supplier");
      assert.ok(await page.locator("input[name=contactId]").inputValue());
      await preview("new-purchase");
      for (const [k, v] of Object.entries({
        name: "Supplier",
        seat: "Brno",
        dic: "CZ12345678",
        document: "201412509",
        description: "Material",
        unitNet: "33150",
      }))
        await fill(k, v);
      await submit();
      await hide();
      await wait(".purchase-row");
      await wait('button[title="doklad.pdf"]');
      await preview("purchase-detail");
      assert.match(await page.locator(".purchase-row").innerText(), /40\s111,50/);
      for (const register of ["issuedAdvance", "receivedAdvance"]) {
        await page.locator(register === "issuedAdvance" ? "[data-page=invoice]" : "[data-page=purchase]").click();
        await page.locator("[data-page=" + register + "]").click();
        await page.waitForURL(
          dashboard + (register === "issuedAdvance" ? "/invoices/issued-advances" : "/invoices/received-advances"),
        );
        await checkDocuments(register === "issuedAdvance" ? "invoice" : "purchase");
        await action(register === "issuedAdvance" ? "issue" : "receive");
        await page.locator("select[name=documentKind]").selectOption("advance");
        if (register === "receivedAdvance") await fill("document", "ZP-100");
        else assert.equal(await page.locator("[name=number]").inputValue(), "ZV26/00023");
        assert.equal(
          await page.locator("[name=variableSymbol]").inputValue(),
          register === "issuedAdvance" ? "2600023" : "100",
        );
        await fill("name", "Test");
        await fill("seat", "Brno");
        await fill("amount", "10000,50");
        await fill("description", "Záloha na služby");
        await submit();
        await hide();
        await wait(".advance-row.selected");
        assert.match(await page.locator(".advance-row").innerText(), /10\s000,50/);
        if (register === "issuedAdvance") {
          assert.ok(page.url().endsWith("/issued-advances/ZV26%2F00023"));
          await page.reload();
          await wait(".advance-row.selected");
          await preview("advance-register");
          await checkDocuments("invoice");
          await page.keyboard.press("Insert");
          assert.equal(await page.locator("[name=number]").inputValue(), "ZV26/00024");
          await action("close");
          await hide();
          await page.getByRole("link", { name: /Daňový doklad k přijaté platbě/ }).click();
          await fill("description", "Přijatá úplata");
          await fill("net", "100");
          await submit();
          await hide();
          await wait(".document-row.selected");
          await page.getByRole("link", { name: /Vyúčtovací faktura/ }).click();
          await fill("description", "Vyúčtování služeb");
          await fill("net", "300");
          await submit();
          await hide();
          await wait(".document-row.selected");
          assert.match(await page.locator(".document-row.selected").innerText(), /242,00/);
        }
      }
      await page.locator("[data-page=documents]").click();
      await checkDocuments("invoice");
      await preview("document-list");
      for (const size of [
        { width: 375, height: 720 },
        { width: 1370, height: 875 },
      ]) {
        await page.setViewportSize(size);
        await checkDocumentLayout();
        const last = page.locator(".register tbody tr").last();
        await last.evaluate((el) => el.scrollIntoView({ block: "end" }));
        const lastRow = await last.boundingBox();
        const fab = await toolbar.getByRole("group", { name: "Nový doklad" }).boundingBox();
        assert.ok(lastRow && fab && lastRow.y + lastRow.height <= fab.y, JSON.stringify({ lastRow, fab, size }));
      }
      await page.locator("[data-page=purchase]").click();
      await checkDocuments("purchase");
      await preview("received-list");
      await page.locator('input[type="search"]').fill("supplier");
      await page.waitForURL(/q=supplier/);
      await page.reload();
      await wait(".purchase-row");
      assert.equal(await page.locator(".register tbody tr").count(), 1);
      await page.locator("[data-page=people]").click();
      await wait("td:has-text('Supplier')");
      await preview("contacts");
      await page.locator("[data-page=settings]").click();
      await action("appearance");
      await wait("[data-layout=modern]");
      const downloadingTheme = page.waitForEvent("download");
      await page.locator("a.download").click();
      const zip = await downloadingTheme;
      await page
        .locator('input[accept*="zip"]')
        .setInputFiles({ name: "vzor.zip", mimeType: "application/zip", buffer: await streamBuffer(await zip.createReadStream()) });
      await wait('a[download="vzor.zip"]');
      const sampleFrame = page.frameLocator('iframe[title="Vlastní šablona"]');
      await sampleFrame.locator('footer:has-text("13 915,00")').waitFor();
      await preview("template-settings");
      await source.selectOption("exempt");
      await sampleFrame.getByText("Datum plnění", { exact: true }).waitFor();
      await action("edit-sample");
      await fill("buyer", "Vlastní odběratel");
      await sampleFrame.getByText("Vlastní odběratel").waitFor();
      await action("edit-sample");
      await action("save-theme");
      await wait("[data-action=save-theme]:disabled:not([aria-busy=true])");
      await source.selectOption("invoice/26/01");
      await sampleFrame.locator('footer:has-text("121,00")').waitFor();
      await source.selectOption("edited");
      await sampleFrame.getByText("Vlastní odběratel").waitFor();
      await page.goto(invoice);
      await action("preview");
      const frame = page.frameLocator('iframe[title="Vlastní šablona"]');
      await frame.locator("footer").waitFor();
      assert.match(await frame.locator("footer").innerText(), /121,00/);
      assert.equal(await frame.locator("footer").evaluate((node) => getComputedStyle(node).backgroundColor), "rgb(56, 52, 117)");
      await preview("zip-preview");
      const downloading = page.waitForEvent("download");
      await page.getByRole("button", { name: "Stáhnout PDF" }).click();
      const downloaded = await downloading;
      assert.match(downloaded.suggestedFilename(), /\.pdf$/);
      const exported = await streamBuffer(await downloaded.createReadStream());
      assert.equal(exported.toString("ascii", 0, 5), "%PDF-");
      await page.getByRole("button", { name: "Zavřít náhled" }).click();
      await hide();
      await page.locator("[data-page=overview]").click();
      await page.waitForURL(dashboard);
      await wait(".recent-row");
      assert.deepEqual(await page.locator(".dashboard-summary strong").allTextContents(), [
        "121,00 Kč",
        "21,00 Kč",
        "100,00 Kč",
      ]);
      assert.equal(await page.locator(".recent-row").count(), 2);
      await action("declare");
      await page.waitForURL(dashboard + "/settings");
      await page.locator("[name=regime][value=tax-records]").check();
      await page.locator("[name=expenseMethod]").selectOption("actual");
      await preview("declare");
      await submit();
      await page.waitForURL(dashboard);
      await page.reload();
      await wait(".dashboard");
      assert.match(await page.locator(".subject-summary").innerText(), /Daňová evidence.*Skutečné výdaje/);
      assert.equal(await page.locator(".recent-row").count(), 2);
      assert.equal(await page.locator("[data-action=declare]").count(), 0);
      assert.equal(await page.locator("[data-page=journal], [data-page=bank]").count(), 0);
      await preview("populated");
      await page.goto(supplyUrl);
      await clickText("Vystavit fakturu");
      await wait("[data-document-editor]");
      assert.equal(await page.locator("input[name=quantity]").inputValue(), "6");
      assert.equal(await page.locator("input[name=ico]").inputValue(), "12345678");
      await fill("name", "Odběratel");
      await fill("seat", "Brno");
      await fill("dic", "CZ12345678");
      await submit();
      await hide();
      await page.goto(supplyUrl);
      await wait(".detail a:has-text('Otevřít doklad')");
      await page.locator(".entry:has-text('OBJ-26-01')").click();
      await wait(".detail a:has-text('Otevřít doklad')");
      await preview("order-invoiced");
      await page.locator(".detail a:has-text('Otevřít doklad')").click();
      await page.locator("main a:has-text('Podklady')").click();
      await wait(".entry:has-text('Faktura')");
      assert.equal(await page.locator(".entry").count(), 1);
      await page.goto(dashboard + "/inbox/new");
      await checkEvidencePage();
      await chooseEvidenceKind("invoice");
      await evidenceNumber.fill("201412509");
      await saveEvidence.click();
      await assignInvoice.click();
      const invoicePicker = evidencePage.getByLabel("Propojit s");
      assert.equal(await invoicePicker.locator("option").count(), 2);
      assert.match(await invoicePicker.locator("option").last().innerText(), /Faktura 201412509 · Supplier/);
      await invoicePicker.selectOption({ index: 1 });
      await evidencePage.getByRole("button", { name: "Propojit", exact: true }).click();
      await evidencePage.getByRole("link", { name: /Faktura 201412509 · Supplier/ }).waitFor();
      assert.ok(await assignInvoice.isHidden());
      await page.reload();
      await evidencePage.getByRole("link", { name: /Faktura 201412509 · Supplier/ }).waitFor();
      await page.goto(dashboard + "/inbox/new");
      await saveEvidence.waitFor();
      await chooseEvidenceKind("order");
      await evidenceNumber.fill("OBJ-26-02");
      await evidenceForm.locator("[name=buyer]").fill("12345678");
      await saveEvidence.click();
      await createOrder.waitFor();
      assert.ok(await linksHeading.isVisible());
      const fullWidth = await createOrder.evaluate((link) => {
        link.scrollIntoView({ block: "center" });
        const box = link.getBoundingClientRect();
        const title = link.closest("section")!.querySelector("h3")!.getBoundingClientRect();
        return (
          !link.closest("details, .MuiAccordion-root") &&
          Math.abs(box.left - title.left) <= 1 &&
          Math.abs(box.right - title.right) <= 1
        );
      });
      assert.ok(fullWidth, "Create order must span the always visible Vazby section");
      await preview("inbox-links");
      await createOrder.click();
      await evidencePage.waitFor({ state: "hidden" });
      assert.equal(await page.locator("input[name=reference]").inputValue(), "OBJ-26-02");
      await fill("description1", "Papír");
      await fill("price1", "12");
      await clickText("Uložit záznam");
      await wait(".detail a:has-text('Objednávka OBJ-26-02')");
      const membersDb = db.em.fork();
      const teammate = crypto.randomUUID();
      membersDb.create(User, {
        id: teammate,
        email: teammate + "@example.test",
        firstName: "Jan",
        lastName: "Liška",
        created: Date.now(),
      });
      membersDb.create(Membership, {
        subject: decodeURIComponent(new URL(dashboard).pathname.split("/").at(-1)!),
        user: teammate,
        role: "accountant",
      });
      await membersDb.flush();
      const taskNav = page.locator("[data-page=task]");
      await taskNav.click();
      const taskView = page.locator("[data-view=task]");
      const taskTable = taskView.locator("table");
      const taskRow = taskTable.locator("tbody tr").filter({ hasText: "Deduplikuj sklad" });
      const taskLink = taskRow.locator("a").filter({ hasText: "Deduplikuj sklad" });
      const commentCount = taskRow.locator("[data-comments]");
      const author = taskView.getByRole("combobox", { name: "Autor", exact: true });
      const assignee = taskView.getByRole("combobox", { name: "Řešitel", exact: true });
      const taskStatus = taskView.locator("select[name=taskStatus]");
      const taskAssignees = taskView.locator("button[name=taskAssignees]");
      const peopleMenu = page.getByRole("menu", { name: "Řešitelé úkolu" });
      const eva = peopleMenu.getByRole("menuitemcheckbox", { name: "Eva Nová" });
      const jan = peopleMenu.getByRole("menuitemcheckbox", { name: "Jan Liška" });
      const finishPicking = async () => {
        await peopleMenu.getByRole("menuitem", { name: "Hotovo" }).click();
        await peopleMenu.waitFor({ state: "hidden" });
      };
      const assigneeIds = (task: { assignees: { id: string }[] }) => task.assignees.map((actor) => actor.id);
      const checkTaskFields = async (status: "open" | "working", names = "Bez řešitele") => {
        await taskStatus.locator(`option[value="${status}"]:checked`).waitFor({ state: "attached" });
        await taskAssignees.and(page.getByTitle(names, { exact: true })).waitFor();
      };
      const buckets = ["open", "active", "closed"].map((key) => taskView.locator(`button[data-task-status=${key}]`));
      const [openTasks, activeTasks, closedTasks] = buckets;
      const checkBuckets = async (open: number, active: number, closed: number) => {
        for (const [index, count] of [open, active, closed].entries()) {
          await buckets[index].filter({ hasText: String(count) }).waitFor();
        }
        await taskTable.waitFor();
      };
      const saveTask = async (edit: () => Promise<unknown>) => {
        const [response] = await Promise.all([
          page.waitForResponse((r) => r.url().endsWith("/tasks") && r.request().method() === "POST"),
          edit(),
        ]);
        return (await response.json()).task;
      };
      const taskAction = (name: string, container = taskView) =>
        saveTask(() => container.getByRole("button", { name, exact: true }).click());
      await checkBuckets(0, 0, 0);
      await checkTaskFields("open");
      assert.equal(await taskNav.innerText(), "Úkoly");
      assert.equal(await page.title(), "Úkoly · Open Accounting");
      await checkHeaderText();
      assert.ok(await taskView.getByRole("heading", { name: "Úkoly", level: 1, exact: true }).isVisible());
      assert.deepEqual(await titleStyle("Úkoly"), overviewStyle);
      assert.deepEqual(await tabStyle(openTasks), inboxTabStyle);
      assert.equal(await taskView.getByRole("searchbox").count(), 0);
      assert.equal(await taskView.locator(".tabs, [role=tablist]").count(), 0);
      assert.doesNotMatch(await taskView.innerText(), /Nový návrh|Historie|Importy|Zahozené/);
      assert.match(await openTasks.innerText(), /Otevřené/);
      assert.match(await activeTasks.innerText(), /Aktivní/);
      assert.match(await closedTasks.innerText(), /Uzavřené/);
      assert.equal(await taskTable.locator("tbody a").count(), 0);
      assert.ok(page.url().endsWith("/task"));
      const taskRoot = page.url();
      const prompt = page.locator("textarea[name=prompt]");
      const attachments = page.locator("[data-view=task] input[type=file]");
      const sample = (name: string) => ({ name, mimeType: "text/plain", buffer: Buffer.from("Podklad") });
      const attachmentList = taskView.locator('form ul[aria-label="Přílohy"]');
      const checkAttachments = async (...names: string[]) => {
        await attachmentList.waitFor();
        const cards = attachmentList.getByRole("listitem");
        assert.equal(await cards.count(), names.length);
        const list = await attachmentList.boundingBox();
        const input = await prompt.boundingBox();
        assert.ok(list && input && list.y + list.height <= input.y);
        for (const [index, name] of names.entries()) {
          const card = cards.nth(index);
          assert.equal(await card.locator("strong").textContent(), name);
          assert.equal(await card.locator("[title]").first().getAttribute("title"), name);
          assert.ok(await card.locator("svg:not(button svg)").first().isVisible());
          assert.ok(await card.getByRole("button", { name: "Odebrat přílohu " + name, exact: true }).isVisible());
        }
      };
      const promptBox = await prompt.boundingBox();
      const taskTableBox = await taskTable.boundingBox();
      assert.ok(promptBox && taskTableBox && promptBox.y + promptBox.height <= taskTableBox.y);
      await preview("tasks-empty");
      const taskText = "Deduplikuj sklad\nPorovnej čísla položek a ověř dodavatele.";
      await prompt.fill(taskText);
      const picker = page.getByRole("dialog", { name: "Vybrat podklady" });
      const pickerSearch = picker.getByRole("combobox", { name: "Hledat podle názvu" });
      const openPicker = async () => {
        await taskView.getByRole("button", { name: "Z podkladů", exact: true }).click();
        await pickerSearch.and(page.locator(":focus")).waitFor();
      };
      const pickSource = async (name: string) => {
        await pickerSearch.fill(name);
        const option = page.getByRole("option", { name });
        await option.waitFor();
        assert.equal(await page.getByRole("listbox").getByRole("option").count(), 1);
        await option.click();
      };
      const sourceNames = ["priloha.txt", "objednavka.pdf"];
      await openPicker();
      await pickerSearch.fill(disposableFile);
      await picker.getByText("Žádné podklady neodpovídají hledání").waitFor();
      await pickSource(sourceNames[0]);
      await pickerSearch.fill("OBJEDNAVKA");
      await picker.getByRole("option", { name: /objednavka.pdf/ }).waitFor();
      await pickerSearch.press("Enter");
      const attachSelected = picker.getByRole("button", { name: /^Připojit/ });
      assert.match(await attachSelected.innerText(), /2/);
      await preview("task-podklady");
      await attachSelected.click();
      await picker.waitFor({ state: "hidden" });
      await checkAttachments(...sourceNames);
      await openPicker();
      await pickSource("rozpoznani.isdoc");
      assert.match(await attachSelected.innerText(), /3/);
      await picker.getByRole("button", { name: "Zrušit" }).click();
      await picker.waitFor({ state: "hidden" });
      await checkAttachments(...sourceNames);
      for (const name of sourceNames) {
        await attachmentList.getByRole("button", { name: "Odebrat přílohu " + name }).click();
      }
      assert.equal(await attachmentList.count(), 0);
      const duplicate = "Sklad-duplikat-2026-archiv-5CD8.txt";
      await attachments.setInputFiles([sample("Sklad.txt"), sample(duplicate), sample("Položky.txt")]);
      await checkAttachments("Sklad.txt", duplicate, "Položky.txt");
      await attachmentList.getByRole("button", { name: "Odebrat přílohu " + duplicate }).click();
      await checkAttachments("Sklad.txt", "Položky.txt");
      assert.equal(await prompt.inputValue(), taskText);
      await preview("task-attachments");
      await clickText("Vytvořit úkol");
      await wait("h2:has-text('Deduplikuj sklad')");
      await openPicker();
      await pickerSearch.fill("Sklad.txt");
      const noMatches = picker.getByText("Žádné podklady neodpovídají hledání");
      await noMatches.waitFor();
      const area = await picker.locator(".results").boundingBox();
      const message = await noMatches.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect().toJSON();
      });
      assert.ok(area && Math.abs(area.x + area.width / 2 - (message.x + message.width / 2)) < 2);
      assert.ok(area && Math.abs(area.y + area.height / 2 - (message.y + message.height / 2)) < 2);
      await pickerSearch.press("Escape");
      await picker.waitFor({ state: "hidden" });
      await checkTaskFields("open");
      const taskUrl = page.url();
      assert.match(taskUrl.slice(taskRoot.length), /^\/[a-f0-9-]+$/);
      await wait("article a:has-text('Sklad.txt')");
      await wait("article a:has-text('Položky.txt')");
      assert.equal(await taskView.locator("article a").filter({ hasText: duplicate }).count(), 0);
      await taskNav.click();
      await checkBuckets(1, 0, 0);
      assert.equal(await taskLink.innerText(), "Úkol #001 - Deduplikuj sklad Porovnej čísla položek a…");
      await openTasks.click();
      await chooseListFilter(assignee, "Bez řešitele");
      assert.equal((await commentCount.innerText()).trim(), "0");
      await taskLink.click();
      await page.waitForURL(taskUrl);
      const claimed = await taskAction("Převzít úkol");
      assert.equal(claimed.assignees.length, 1);
      const memberId = claimed.assignees[0].id;
      await wait("button:has-text('Uvolnit úkol')");
      await checkTaskFields("working", "Eva Nová");
      await prompt.fill("Začněte prosím kontrolou dodavatele.");
      await attachments.setInputFiles(sample("Dodavatel.txt"));
      await openPicker();
      await pickSource("priloha.txt");
      await attachSelected.click();
      await picker.waitFor({ state: "hidden" });
      await checkAttachments("priloha.txt", "Dodavatel.txt");
      await clickText("Odeslat");
      await wait("article p:has-text('Začněte prosím')");
      await wait("article a:has-text('priloha.txt')");
      await wait("article a:has-text('Dodavatel.txt')");
      assert.equal(await attachmentList.locator("li").count(), 0);
      await preview("task");
      await page.locator("article a:has-text('Dodavatel.txt')").click();
      await checkEvidencePage();
      await evidencePage.getByRole("link", { name: "Úkol #001" }).waitFor();
      await returnToInbox();
      await wait(".entry[data-status=sorted]:has-text('Dodavatel.txt')");
      await wait(".entry[data-status=sorted]:has-text('Sklad.txt')");
      await wait(".entry[data-status=sorted]:has-text('201412509')");
      await evidenceRow("Dodavatel.txt").detail.click();
      await evidencePage.getByRole("link", { name: "Úkol #001" }).click();
      await evidencePage.waitFor({ state: "hidden" });
      await page.waitForURL(taskUrl);
      await wait("article a:has-text('Dodavatel.txt')");
      await taskNav.click();
      await checkBuckets(0, 1, 0);
      await activeTasks.click();
      assert.equal((await commentCount.innerText()).trim(), "1");
      await preview("tasks");
      await chooseListFilter(author, "Eva Nová");
      await chooseListFilter(assignee, "Bez řešitele");
      await taskLink.waitFor({ state: "hidden" });
      await taskTable.waitFor();
      assert.equal(await taskTable.locator("tbody a").count(), 0);
      await chooseListFilter(assignee, "Eva Nová");
      await taskLink.click();
      await clickText("Zahájit návrh");
      await wait("[data-draft-banner]");
      await page.waitForURL(taskRoot + "/changes/*");
      const draftUrl = page.url();
      await page.locator("[data-page=people]").click();
      await clickText("Nový kontakt");
      await fill("name", "Nový dodavatel");
      await fill("seat", "Rovná 1, Brno");
      await clickText("Uložit do návrhu");
      await hide();
      await wait("td:has-text('Nový dodavatel')");
      await preview("work-active");
      await clickText("Odložit");
      await wait("a:has-text('Přejít na úkol')");
      assert.equal(await page.getByText("Potvrdit změny", { exact: true }).count(), 0);
      await page.locator("[data-page=people]").click();
      await wait("button:has-text('Nový kontakt')");
      assert.equal(await page.locator("td:has-text('Nový dodavatel')").count(), 0);
      await page.goto(draftUrl.replace("/task/changes/", "/work/") + "?revision=1#detail");
      await page.waitForURL(draftUrl + "?revision=1#detail");
      await clickText("Aktuální verze");
      await wait("a:has-text('Přejít na úkol')");
      await preview("work-review");
      await clickText("Přejít na úkol");
      await page.waitForURL(taskUrl);
      await wait("article:has-text('Úprava návrhu')");
      await clickText("Zahájit návrh");
      await wait("[data-draft-banner]");
      await page.locator("[data-page=people]").click();
      await clickText("Nový kontakt");
      await fill("name", "Odmítnutý kontakt");
      await fill("seat", "Rovná 2, Brno");
      await clickText("Uložit do návrhu");
      await hide();
      await wait("td:has-text('Odmítnutý kontakt')");
      await clickText("Odložit");
      await clickText("Přejít na úkol");
      await page.waitForURL(taskUrl);
      await clickText("Požádat o kontrolu");
      await wait("button:has-text('Vrátit k doplnění')");
      await preview("task-progress");
      await clickText("Dokončit úkol");
      const completionDialog = page.getByRole("dialog");
      await completionDialog.getByRole("checkbox", { name: /Nový dodavatel/ }).check();
      await completionDialog.getByRole("button", { name: "Zkontrolovat výběr" }).click();
      await completionDialog.getByText("Odmítnout", { exact: true }).waitFor();
      await completionDialog.getByText("Přijmout", { exact: true }).waitFor();
      await preview("task-completion");
      const completedTask = await taskAction("Potvrdit a dokončit", completionDialog);
      assert.equal(completedTask.outcome, "done");
      assert.deepEqual(
        completedTask.changes.map((w: { phase: string }) => w.phase),
        ["discarded", "committed"],
      );
      await wait("button:has-text('Znovu otevřít')");
      await wait("article:has-text('Přijetí návrhu')");
      await wait("article:has-text('Odmítnutí návrhu')");
      assert.deepEqual(
        await page
          .locator('ol[aria-label="Historie úkolu"] > li')
          .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-event"))),
        ["open", "claim", "comment", "change", "change", "change", "change", "review", "change", "change", "close"],
      );
      await taskNav.click();
      await checkBuckets(0, 0, 1);
      await closedTasks.click();
      assert.equal((await commentCount.innerText()).trim(), "1");
      await taskLink.click();
      assert.equal((await taskAction("Znovu otevřít")).outcome, undefined);
      await wait("button:has-text('Dokončit úkol')");
      await page.locator("[data-page=people]").click();
      await wait("td:has-text('Nový dodavatel')");
      assert.equal(await page.locator("td:has-text('Odmítnutý kontakt')").count(), 0);
      await taskNav.click();
      await checkBuckets(0, 1, 0);
      await activeTasks.click();
      await taskLink.waitFor();
      await checkTaskFields("open");
      await prompt.fill("Prověřit duplicitu");
      await taskStatus.selectOption("working");
      await taskAssignees.click();
      await eva.click();
      await jan.click();
      assert.equal(await peopleMenu.getByRole("menuitemcheckbox", { checked: true }).count(), 2);
      await jan.click();
      await finishPicking();
      const createdTask = await taskAction("Vytvořit úkol");
      assert.equal(createdTask.status, "working");
      assert.deepEqual(assigneeIds(createdTask), [memberId]);
      await wait("h2:has-text('Prověřit duplicitu')");
      await checkTaskFields("working", "Eva Nová");
      await wait("article:has-text('Zadání · Řeší se · Eva Nová')");
      await taskAssignees.and(page.locator(":enabled")).press("Enter");
      assert.equal(await eva.getAttribute("aria-checked"), "true");
      const shared = await saveTask(() => jan.click());
      assert.deepEqual(assigneeIds(shared), [memberId, teammate]);
      await peopleMenu.getByRole("menuitemcheckbox", { name: "Jan Liška", checked: true }).waitFor();
      await page.keyboard.press("Escape");
      await peopleMenu.waitFor({ state: "hidden" });
      await checkTaskFields("working", "Eva Nová, Jan Liška");
      await taskNav.click();
      await checkBuckets(0, 2, 0);
      await activeTasks.click();
      await chooseListFilter(assignee, "Jan Liška");
      assert.equal(new URL(page.url()).searchParams.get("status"), "active");
      const sharedRow = taskTable.locator("tbody tr").filter({ hasText: "Prověřit duplicitu" });
      await taskRow.waitFor({ state: "hidden" });
      assert.equal(await sharedRow.locator("a").innerText(), "Úkol #002 - Prověřit duplicitu…");
      assert.equal(await sharedRow.locator(".assignee").getAttribute("title"), "Eva Nová, Jan Liška");
      await sharedRow.getByRole("link").click();
      await taskAssignees.click();
      const cleared = await saveTask(() => peopleMenu.getByRole("menuitem", { name: "Zrušit výběr" }).click());
      await finishPicking();
      assert.equal(cleared.status, "working");
      assert.deepEqual(assigneeIds(cleared), []);
      await checkTaskFields("working");
      assert.equal((await saveTask(() => taskStatus.selectOption("open"))).status, "open");
      await checkTaskFields("open");
      await taskAssignees.click();
      const assigned = await saveTask(() => eva.click());
      await finishPicking();
      assert.equal(assigned.status, "open");
      assert.deepEqual(assigneeIds(assigned), [memberId]);
      await page.reload();
      await checkTaskFields("open", "Eva Nová");
      await wait("article:has-text('Změna stavu · Otevřeno')");
      await wait("article:has-text('Přiřazení · Jan Liška')");
      await wait("article:has-text('Odebrání · Eva Nová, Jan Liška')");
      await wait("article:has-text('Přiřazení · Eva Nová')");
      const working = await saveTask(() => taskStatus.selectOption("working"));
      assert.deepEqual(assigneeIds(working), [memberId]);
      await checkTaskFields("working", "Eva Nová");
      assert.deepEqual(assigneeIds(await taskAction("Uvolnit úkol")), []);
      await checkTaskFields("open");
      await wait("button:has-text('Odstranit úkol')");
      assert.equal((await taskAction("Uzavřít bez dokončení")).outcome, "cancelled");
      await wait("button:has-text('Znovu otevřít')");
      await taskNav.click();
      await checkBuckets(0, 1, 1);
      await closedTasks.click();
      await taskTable.locator("tbody a").filter({ hasText: "Prověřit duplicitu" }).click();
      await clickText("Odstranit úkol");
      await page.getByRole("dialog").getByRole("button", { name: "Zrušit" }).click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await clickText("Odstranit úkol");
      assert.ok((await taskAction("Odstranit", page.getByRole("dialog"))).deletedAt);
      await checkBuckets(0, 1, 0);
      assert.equal(await closedTasks.getAttribute("aria-pressed"), "true");
      await taskTable.waitFor();
      assert.equal(await taskTable.locator("tbody a").count(), 0);
      await attachments.setInputFiles(sample("Faktura.txt"));
      await clickText("Vytvořit úkol");
      await wait("h2:has-text('Úkol #003')");
      await taskNav.click();
      await checkBuckets(1, 1, 0);
      assert.equal(await taskTable.locator("tbody a").innerText(), "Úkol #003");
      await page.goto(taskRoot + "?phase=committed");
      await wait(".item:has-text('Deduplikuj sklad')");
      await preview("history");
      await wait(".item:has-text('Přidání souboru · Dodavatel.txt')");
      await page.goto(taskRoot + "/imports");
      await page.waitForURL(taskRoot + "/imports");
      const json = JSON.stringify({
        key: "import",
        change: {
          title: "Import objednávky",
          sources: [],
          operations: [
            {
              id: crypto.randomUUID(),
              command: {
                type: "evidence",
                data: { type: "capture", files: [], data: { kind: "order", number: "2026/300" } },
              },
            },
          ],
        },
      });
      await attachments.setInputFiles({
        name: "objednavka.jsonl",
        mimeType: "application/x-ndjson",
        buffer: Buffer.from(json),
      });
      await wait("span:has-text('Ve frontě')");
      await runImport(db);
      await wait("span:has-text('Zpracováno')");
      await preview("imports");
      await clickText("Zkontrolovat návrhy");
      await clickText("Import objednávky");
      await clickText("Uložit nový náhled");
      await clickText("Zahodit");
      await clickText("Zahodit návrh");
      await wait("span:has-text('Zahozeno')");
      await page.locator("[data-page=settings]").click();
      await clickText("Agenti");
      await wait("button:has-text('Vytvořit přístup')");
      await preview("agents");
      await action("switch");
      await action("company");
      await page.waitForURL(origin + "/subjects/new");
      await wait("[name=ico]");
      assert.equal(await page.locator("[name=firstName]").count(), 0);
      await page.locator("[name=kind][value=company]").check();
      for (const field of ["name", "ico", "dic", "seat"]) {
        const input = page.locator("[name=" + field + "]");
        assert.ok(await input.isVisible());
        assert.equal(await input.inputValue(), "");
      }
      await preview("company-fields");
      const companyLayout = await wizardLayout();
      await fill("ico", "123");
      await fill("dic", "DE12345678");
      await submit();
      const legalHint = '.setup-pair a[href$="2009-280#p130-1"]';
      await wait(legalHint);
      await wait("[name=ico][aria-invalid=true]");
      assert.deepEqual(await wizardLayout(), companyLayout);
      await preview("identity-errors");
      await fill("dic", "CZ123");
      await page.getByText(/8 až 10 číslic/).waitFor();
      assert.equal(await page.locator(legalHint).count(), 0);
      await fill("dic", "");
      await fill("ico", "");
      await fill("name", "Škoda");
      await wait('[role=listbox] [data-match="10000000"]');
      await page.locator('[data-match="10000004"]').scrollIntoViewIfNeeded();
      await wait('[role=listbox] [data-match="10000005"]');
      assert.equal(await page.locator("[role=option]").count(), 6);
      await preview("company-suggestions");
      await fill("name", "skoda aut");
      await wait("form button[type=submit][aria-busy=false]");
      assert.equal(searches.at(-1), "skoda aut");
      assert.equal(await page.locator("[role=option]").count(), 1);
      assert.equal(await subjectName.inputValue(), "skoda aut");
      await subjectName.press("Escape");
      assert.equal(await page.locator("[role=listbox]").count(), 0);
      await subjectName.press("ArrowDown");
      await page.locator('[data-match="10000000"]').click();
      assert.equal(await subjectName.inputValue(), "Škoda Auto a.s.");
      assert.equal(await page.locator("[name=ico]").inputValue(), "10000000");
      await fill("name", "Unknown");
      await page.getByText("Žádná shoda v ARES").waitFor();
      await submit();
      await wait("[name=name][aria-invalid=true]");
      assert.equal(await page.locator("[name=name]").inputValue(), "Unknown");
      assert.equal(await page.locator("[name=registry]").count(), 0);
      const slow = page.waitForRequest((request) => request.url().endsWith("/api/ares"));
      await fill("ico", "99999999");
      await slow;
      try {
        await page.locator("[name=kind][value=osvc]").check();
        assert.equal(await page.locator("[name=name]").inputValue(), "Eva Nová");
        assert.equal(await page.locator("[name=registry]").count(), 0);
        await page.locator("[name=kind][value=company]").check();
        assert.equal(await page.locator("[name=registry]").count(), 0);
        await fill("ico", "22222222");
        await wait('[name=seat][value="Praha"]');
      } finally {
        releaseSlow();
      }
      assert.equal(await page.locator("[name=name]").inputValue(), "Pokus, s.r.o.");
      assert.equal(await page.locator("[name=seat]").inputValue(), "Praha");
      assert.equal(await page.locator("[name=dic]").inputValue(), "");
      await fill("seat", "Unconfirmed");
      await submit();
      await wait("[name=seat][aria-invalid=true]");
      await fill("seat", "Praha");
      await submit();
      assert.equal(await page.locator("[name=regime]").count(), 0);
      assert.equal(await page.locator("[data-action=vat-change], [name=vatFrom]").count(), 0);
      const vatStatus = page.locator("[name=vatStatus]");
      const vatFeedback = page.locator(".regime-form .field-feedback");
      const missingDic = "U subjektu chybí DIČ ověřené v ARES";
      const vatLayout = await wizardLayout();
      for (const status of ["payer", "identified-person"]) {
        await vatStatus.selectOption(status);
        await wait("[name=vatStatus][aria-invalid=true]");
        assert.equal(await vatFeedback.textContent(), missingDic);
        assert.equal(await feedbackSpacing(), profileSpacing);
        assert.equal(await page.locator(".regime-form [role=alert]").count(), 0);
        assert.ok(await page.locator("form button[type=submit]").isDisabled());
        assert.deepEqual(await wizardLayout(), vatLayout);
      }
      await vatStatus.selectOption("non-payer");
      await wait("[name=vatStatus][aria-invalid=false]");
      assert.equal(await vatFeedback.textContent(), "");
      assert.deepEqual(await wizardLayout(), vatLayout);
      assert.equal(await wizardWidth(), desktopLayout[0][2]);
      assert.equal(await page.locator(".setup .MuiStep-root").count(), 2);
      await preview("company-regime");
      await submit();
      await wait(".dashboard");
      assert.equal(await page.locator(".recent-row").count(), 0);
      assert.match(await page.locator(".subject-summary").innerText(), /Podvojné účetnictví.*Neplátce/);
      const companyDashboard = page.url();
      await action("vat-settings");
      await wait("[data-action=vat-change]");
      assert.ok(page.url().endsWith("/settings/vat"));
      await page.getByRole("row", { name: "Upravit počáteční stav DPH" }).click();
      assert.equal(await page.locator("[name=vatStatus]").inputValue(), "non-payer");
      assert.equal(await page.locator("[name=vatFrom]").count(), 0);
      await page.getByText("Zrušit", { exact: true }).click();
      await action("vat-change");
      await page.locator("[name=vatChange]").selectOption("identified-person");
      await page.locator('button[form="vat-form"]').click();
      await wait("[name=vatFrom][aria-invalid=true]");
      await fill("vatFrom", "2026-01-01");
      await page.locator('button[form="vat-form"]').click();
      await page.getByText(missingDic).waitFor();
      await page.getByText("Zrušit", { exact: true }).click();
      await page.locator("#vat-form").waitFor({ state: "detached" });
      assert.equal(await page.getByRole("table", { name: "Vztah k DPH" }).locator("tbody tr").count(), 1);
      await page.goBack();
      await wait(".dashboard");
      await action("issue");
      await wait("[name=unitNet]");
      assert.equal(await page.locator("[name=rate]").count(), 0);
      await fill("name", "Buyer");
      await fill("seat", "Brno");
      await fill("description", "Services");
      await fill("unitNet", "100");
      await submit();
      await hide();
      await wait(".invoice-row");
      assert.match(await page.locator(".facts").innerText(), /Bez DPH/);
      assert.match(await page.locator(".balance").innerText(), /100,00/);
      await action("home");
      assert.equal(await home.locator(".MuiTouchRipple-root").count(), 0);
      await page.waitForURL(companyDashboard);
      await wait(".dashboard");
      await page.goto(origin + "/subjects");
      await page.waitForURL(companyDashboard);
      await wait(".dashboard");
      await action("switch");
      await wait("[data-company]");
      assert.equal(await page.locator("[data-company]").count(), 2);
      assert.match(await page.locator("[role=dialog]").innerText(), /OSVČ/);
      await action("company");
      await page.getByRole("link", { name: "Zrušit" }).click();
      await page.waitForURL(companyDashboard);
      await openSecurity();
      await action("close");
      await page.waitForURL(companyDashboard);
      await signOut();
      await wait(".welcome");
      await page.goto(invoice + "/items");
      await page.waitForURL(origin + "/sign-in");
      await action("sign-in-passkey");
      await hide();
      await page.waitForURL(invoice + "/items");
      await wait('[data-tab="1"][aria-selected="true"]');
      await action("home");
      await page.waitForURL(dashboard);
      await action("switch");
      await page.locator("[data-company]").filter({ hasText: "Pokus, s.r.o." }).click();
      await page.waitForURL(companyDashboard);
      await switcher.filter({ hasText: "Pokus, s.r.o." }).waitFor();
      await page.keyboard.press("Control+u");
      await page.locator("[data-company]").filter({ hasText: "Martin Veselý" }).click();
      await page.waitForURL(dashboard);
      await wait(".recent-row");
      await page.locator(".recent-row").first().click();
      await wait(".invoice-row");
      await action("home");
      await openSecurity();
      await action("backup");
      await wait("[data-action=enroll]");
      await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
      const second = await add();
      await interruptCreation();
      await action("enroll-local");
      await hide();
      assert.equal(passkeyRequests.at(-1), "/api/auth/enroll");
      await openSecurity();
      await wait(".option");
      assert.equal(await page.locator(".option").count(), 2);
      await page.locator(".option button").first().click();
      await hide();
      await openSecurity();
      await wait(".option");
      assert.equal(await page.locator(".option").count(), 1);
      await action("codes");
      await wait(".codes");
      const fresh = await page.locator(".codes code").allTextContents();
      assert.notEqual(fresh[0], backup[0]);
      await action("saved");
      await hide();
      await signOut();
      await action("sign-in");
      await action("recover");
      await confirm(fresh[0]);
      await wait("[data-action=resume]");
      await action("close");
      await hide();
      await action("sign-in");
      await action("sign-in-passkey");
      await hide();
      await openSecurity();
      await action("cancel-recovery");
      await hide();
      await signOut();
      await cdp.send("WebAuthn.removeVirtualAuthenticator", second);
      await add();
      await action("sign-in");
      await action("recover");
      await confirm(fresh[1]);
      await wait("[data-action=resume]");
      const em = db.em.fork();
      const account = await em.findOneOrFail(User, { email });
      const pending = await em.findOneOrFail(Recovery, { user: account.id });
      assert.ok(pending.readyAt > Date.now() + 23 * 3600000);
      assert.equal(await em.count(Code, { user: account.id }), 6);
      assert.equal(await em.count(AuthSession, { user: account.id }), 0);
      await action("resume");
      assert.equal(await page.locator("[data-action=enroll]").count(), 0);
      // Advance only this test request and simulate the independent operator decision.
      pending.readyAt = Date.now() - 1;
      await em.flush();
      await page.reload({ waitUntil: "networkidle" });
      await page.waitForURL(origin + "/recover");
      await action("pending");
      await wait("[data-action=resume]");
      assert.equal(await page.locator("[data-action=enroll]").count(), 0);
      pending.approved = true;
      await em.flush();
      await action("resume");
      await action("resume");
      await action("enroll");
      await wait(".codes");
      assert.equal(passkeyRequests.at(-1), "/api/auth/enroll");
      assert.notEqual(await page.locator(".codes code").first().textContent(), backup[0]);
      await action("saved");
      await wait(".dashboard");
      assert.equal(await em.count(Key, { user: account.id }), 1);
      assert.equal(await em.count(Code, { user: account.id }), 8);
      assert.equal(await em.count(Recovery, { user: account.id }), 0);
      await signOut();
      await action("sign-in");
      await action("sign-in-passkey");
      await wait(".dashboard");
      await action("switch");
      await action("company");
      await fill("dic", "CZ66666666");
      await page.getByText("DIČ nenalezeno v ARES").waitFor();
      await wait("[name=dic][aria-invalid=true]");
      assert.equal(await page.locator("[name=ico]").inputValue(), "");
      await fill("dic", "cz55555555");
      await fill("seat", "Brno");
      await wait('[name=ico][value="55555555"]');
      assert.equal(await page.locator("[name=seat]").inputValue(), "Brno");
      assert.equal(await page.locator("[name=dic]").inputValue(), "CZ55555555");
      assert.deepEqual(lookups, ["11111111", "99999999", "22222222", "22222222", "22222222", "66666666", "55555555"]);
      assert.equal(await page.locator("[name=registry]").count(), 0);
      await submit();
      await page.locator("[name=regime][value=accounting]").check();
      await page.locator("[name=vatStatus]").selectOption("identified-person");
      const flatTax = page.locator("[name=flatTax]");
      const expenseMethod = page.locator("[name=expenseMethod]");
      const flatTaxHelp = page.getByText(/V tomto režimu neukládáme způsob uplatnění výdajů/);
      await expenseMethod.selectOption("percentage");
      assert.ok(await flatTaxHelp.isVisible());
      assert.equal(await flatTax.getAttribute("aria-describedby"), await flatTaxHelp.getAttribute("id"));
      const expensesLayout = await wizardLayout();
      for (const checked of [true, false]) {
        await flatTax.setChecked(checked);
        assert.ok(await flatTaxHelp.isVisible());
        assert.ok(await expenseMethod.isVisible());
        assert.equal(await expenseMethod.isDisabled(), checked);
        assert.equal(await expenseMethod.inputValue(), "percentage");
        assert.deepEqual(await wizardLayout(), expensesLayout);
      }
      await submit();
      await wait(".dashboard");
      assert.match(
        await page.locator(".subject-summary").innerText(),
        /Podvojné účetnictví.*Identifikovaná osoba.*Výdajový paušál/,
      );
      await action("vat-settings");
      await action("vat-change");
      await fill("vatFrom", "2026-03-01");
      await page.locator("[name=vatChange]").selectOption("payer");
      await preview("dated-vat");
      await page.locator('button[form="vat-form"]').click();
      await page.locator("#vat-form").waitFor({ state: "detached" });
      await page.reload();
      await page.getByRole("row", { name: "Upravit stav od 01.03.2026" }).click();
      assert.equal(await page.locator("[name=vatFrom]").inputValue(), "2026-03-01");
      assert.equal(await page.locator("[name=vatChange]").inputValue(), "payer");
      await page.getByText("Zrušit", { exact: true }).click();
      await page.goBack();
      await wait(".dashboard");
      await action("issue");
      await wait("[name=type]");
      await page.locator("select[name=type]").selectOption("trade");
      await preview("registry-completion");
      const registrationResponse = page.waitForResponse(
        (r) => r.url().endsWith("/registration") && r.request().method() === "POST",
      );
      await submit();
      assert.equal((await (await registrationResponse).json()).book.company.registry.type, "trade");
      await wait("[name=issuedOn]");
      await fill("issuedOn", "2026-03-02");
      await fill("dueOn", "2026-03-16");
      await fill("suppliedOn", "2026-02-28");
      await fill("name", "Buyer");
      await fill("seat", "Praha");
      await fill("description", "Service");
      await fill("unitNet", "100");
      await wait('output.summary:has-text("Bez DPH")');
      await fill("suppliedOn", "2026-03-01");
      await wait('output.summary:has-text("121,00")');
      await submit();
      await hide();
      await wait(".invoice-row");
      assert.match(await page.locator(".balance").innerText(), /121,00/);
      const requests = bookLoads;
      await page.goto(origin + "/subjects/unknown/invoices/issued");
      await wait(".MuiAlert-message");
      assert.match(await page.locator(".MuiAlert-message").innerText(), /Subjekt není dostupný/);
      assert.equal(bookLoads, requests);
      assert.deepEqual(errors, []);
    } catch (e) {
      console.error("Page errors", page.url(), errors, await page.locator(".MuiAlert-message").allTextContents());
      throw e;
    }
  },
);
