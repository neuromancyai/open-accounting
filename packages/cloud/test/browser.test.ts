import { text as streamText } from "node:stream/consumers";
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
import { createApp } from "../src/index.js";
import { Code, Key, AuthSession, Recovery, User } from "../src/db.js";
import { testDatabase } from "./fixture.js";

const browserPath = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const available = process.env.TEST_DATABASE_URL && existsSync(browserPath);
const flow = available ? test : test.skip;

flow(
  "passkeys, profile and subject wizard, ARES, dashboards, invoices and owner recovery",
  { timeout: 130_000 },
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
      if (process.env.OA_PREVIEW) await page.screenshot({ path: ".data/mobile.png", fullPage: true });
      await page.setViewportSize({ width: 1370, height: 875 });
      assert.ok(await illustration.isVisible());
      assert.equal(await page.locator("h1").textContent(), "Otevřené účetnictví pro firmy a OSVČ");
      const nonce = await page.locator('meta[name="style-nonce"]').getAttribute("content");
      const styleNonces = await page.locator("style[data-emotion]").evaluateAll((styles) => styles.map((s) => s.nonce));
      assert.ok(nonce && styleNonces.length > 0 && styleNonces.every((value) => value === nonce));
      assert.equal(await page.locator('link[rel="stylesheet"]').count(), 0);
      assert.equal(await page.locator(".launch-foot a").getAttribute("href"), "https://neuromancy.ai/");
      assert.equal(await page.locator('[href="/demo"]').count(), 0);
      assert.match(await page.locator(".welcome .intro p").innerText(), /programovatelné$/);
      assert.equal(await page.locator('[data-action="sign-in"]').getAttribute("href"), "/sign-in");
      assert.equal(await page.locator('[data-action="sign-up"]').getAttribute("href"), "/sign-up");
      await action("laws");
      await page.waitForURL(origin + "/laws");
      const search = page.locator(".laws-register input[type=search]");
      await wait(".act-heading");
      assert.equal(await page.locator(".act-heading").count(), 19);
      await page.setViewportSize({ width: 375, height: 812 });
      assert.ok(
        await page
          .locator(".laws-register .MuiTableContainer-root")
          .evaluate((el) => el.scrollWidth === el.clientWidth),
      );
      await page.setViewportSize({ width: 1370, height: 875 });
      await search.fill("ucetni doklady");
      await wait(".statute-heading");
      assert.equal(await page.locator(".statute-heading").first().innerText(), "Účetní doklady");
      assert.match(await page.locator(".laws-register tbody .provision").first().innerText(), /§ 11/);
      await search.fill("calculateVat");
      await wait(".laws-register tbody code");
      assert.match(await page.locator(".laws-register tbody").innerText(), /calculateVat/);
      assert.deepEqual(
        await page.locator(".act-meta time").evaluateAll((nodes) => nodes.map((el) => el.getAttribute("datetime"))),
        ["2004-04-23", "2004-05-01"],
      );
      assert.equal(await page.locator(".since").first().innerText(), "0.1.0");
      await search.fill("");
      await page.locator(".laws-register select").last().selectOption("planned");
      await wait(".laws-register tbody .planned");
      assert.equal(await page.locator(".laws-register tbody .partial").count(), 0);
      assert.equal(await page.locator(".since").first().innerText(), "—");
      await page.goBack();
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
      const cardBounds = () =>
        page
          .locator(".plan-options > label")
          .evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().toJSON()));
      const [free, premium] = await cardBounds();
      assert.equal(free.top, premium.top);
      assert.ok(free.right < premium.left);
      assert.equal(await page.locator("[name=plan]").count(), 2);
      assert.ok(await page.locator("[name=plan][value=free]").isChecked());
      assert.ok(await page.locator("[name=plan][value=premium]").isDisabled());
      const freePlan = await page.locator('.plan-options label:has([value="free"])').innerText();
      assert.match(freePlan, /1 subjekt\s+5 kontaktů/);
      assert.match(freePlan, /10 faktur ročně\s+Vydané a přijaté dohromady/);
      const premiumPlan = await page.locator('.plan-options label:has([value="premium"])').innerText();
      assert.match(premiumPlan, /200 Kč\s+za subjekt měsíčně/);
      await preview("plan");
      await page.setViewportSize({ width: 320, height: 700 });
      const [mobileFree, mobilePremium] = await cardBounds();
      assert.ok(mobileFree.bottom < mobilePremium.top);
      assert.equal(mobileFree.left, mobilePremium.left);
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
      assert.equal(await page.locator(".user strong").innerText(), "Eva Nová");
      assert.match(await page.locator(".company").innerText(), /Martin Veselý/);
      const dashboard = page.url();
      assert.equal(await page.getByRole("button", { name: "Obnovit", exact: true }).count(), 0);
      await preview("dashboard");
      await page.locator("[data-page=documents]").click();
      await wait("[data-page=invoice]");
      await wait("[data-page=purchase]");
      await preview("documents");
      await page.locator("[data-page=settings]").click();
      await wait("[data-next=invoice]");
      const settingsNav = page.getByRole("navigation", { name: "Nastavení", exact: true });
      assert.deepEqual(await settingsNav.getByRole("heading").allTextContents(), ["Fakturace", "Obecné"]);
      assert.equal(await page.getByRole("button", { name: "Obnovit", exact: true }).count(), 0);
      const activeSection = settingsNav.locator('a[aria-current="page"]');
      assert.equal(await activeSection.innerText(), "Číselné řady");
      const settingsBox = await settingsNav.boundingBox();
      const formBox = await page.locator("form.panel").boundingBox();
      assert.ok(settingsBox && formBox && settingsBox.x + settingsBox.width <= formBox.x);
      await settingsNav.getByText("Vztah k DPH").click();
      await page.waitForURL(dashboard + "/settings/vat");
      await page.getByRole("heading", { name: "Nastavení DPH" }).waitFor();
      assert.equal(await activeSection.innerText(), "Vztah k DPH");
      await page.setViewportSize({ width: 375, height: 812 });
      await action("settings-menu");
      await settingsNav.waitFor();
      if (process.env.OA_PREVIEW) {
        await page.waitForTimeout(300);
        await page.screenshot({ path: ".data/settings-drawer.png" });
      }
      await settingsNav.getByText("Údaje o zápisu").click();
      await page.waitForURL(dashboard + "/settings/registration");
      await page.getByRole("heading", { name: "Údaje o zápisu" }).waitFor();
      await settingsNav.waitFor({ state: "hidden" });
      assert.equal(await page.locator("[data-action=settings-menu]").innerText(), "Údaje o zápisu");
      await page.setViewportSize({ width: 1370, height: 875 });
      await settingsNav.getByText("Číselné řady").click();
      await fill("issuedAdvance.prefix", "2601");
      assert.ok(await page.locator("[data-action=save-documents]").isDisabled());
      await fill("issuedAdvance.prefix", "ZV26/");
      await fill("issuedAdvance.first", "23");
      await fill("invoice.prefix", "FV26-");
      assert.match(await page.locator("[data-next=issuedAdvance]").innerText(), /ZV26\/00023/);
      await preview("number-series");
      await action("save-documents");
      await wait("[data-action=save-documents]:disabled:not([aria-busy=true])");
      assert.equal(await page.locator("[data-page=settings]").innerText(), "Nastavení");
      await action("appearance");
      await page.waitForURL(dashboard + "/settings/documents/appearance");
      await wait("[data-layout=classic]");
      assert.equal(await activeSection.innerText(), "Vzhled");
      const source = page.locator("select[name=previewSource]");
      await source.selectOption("exempt");
      assert.doesNotMatch(await page.locator("[data-layout]").innerText(), /DPH 21/);
      await source.selectOption("many");
      assert.equal(await page.locator("[data-layout] tbody tr").count(), 12);
      await source.selectOption("long");
      await wait("[data-layout] :text('Ateliér městské architektury')");
      await source.selectOption("standard");
      await page.locator("[data-theme=modern]").click();
      await wait("[data-layout=modern]");
      await preview("appearance");
      await action("edit-sample");
      await fill("buyer", "Upravený odběratel");
      await fill("items.0.price", "1000");
      await page.locator("select[name=rate]").selectOption("12");
      await wait("[data-layout] footer:has-text('4 480,00')");
      await preview("sample-editor");
      await page.locator("[data-theme=classic]").click();
      await wait("[data-layout=classic]:has-text('Upravený odběratel')");
      await page.locator("[data-theme=modern]").click();
      await action("edit-sample");
      await action("save-theme");
      await wait("[data-action=save-theme]:disabled:not([aria-busy=true])");
      await page.reload();
      await wait("[data-layout=modern]");
      assert.doesNotMatch(await page.locator("[data-layout]").innerText(), /Upravený odběratel/);
      await page.locator("[data-page=overview]").click();
      await page.goto(origin + "/");
      await page.waitForURL(dashboard);
      await page.reload();
      await wait(".dashboard");
      assert.equal(await page.locator(".user strong").innerText(), "Eva Nová");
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
      await preview("invoice-layout");
      const contents = await page.locator("[data-layout]").textContent();
      await page.getByRole("button", { name: "Klasický", exact: true }).click();
      await wait("[data-layout=classic]");
      assert.equal(await page.locator("[data-layout]").textContent(), contents);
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
        await action("new-advance");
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
          await action("new-advance");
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
      await preview("document-list");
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
      const zip = await page.request.get(origin + "/api/templates/example.zip");
      assert.ok(zip.ok());
      await page
        .locator('input[accept*="zip"]')
        .setInputFiles({ name: "vzor.zip", mimeType: "application/zip", buffer: await zip.body() });
      await wait('button[title="vzor.zip"]');
      const sampleFrame = page.frameLocator('iframe[title="Vlastní šablona"]');
      await sampleFrame.locator('footer:has-text("13915,00")').waitFor();
      await preview("template-settings");
      await source.selectOption("exempt");
      await sampleFrame.getByText("Bez DPH").waitFor();
      await action("edit-sample");
      await fill("buyer", "Vlastní odběratel");
      await sampleFrame.getByText("Vlastní odběratel").waitFor();
      await action("edit-sample");
      await source.selectOption("invoice/26/01");
      await sampleFrame.locator('footer:has-text("121,00")').waitFor();
      await source.selectOption("edited");
      await sampleFrame.getByText("Vlastní odběratel").waitFor();
      await action("save-theme");
      await wait("[data-action=save-theme]:disabled:not([aria-busy=true])");
      await page.goto(invoice);
      await action("preview");
      const frame = page.frameLocator('iframe[title="Vlastní šablona"]');
      await frame.locator("footer").waitFor();
      assert.match(await frame.locator("footer").innerText(), /121,00/);
      assert.equal(await frame.locator("footer").evaluate((node) => getComputedStyle(node).fontWeight), "700");
      await preview("zip-preview");
      const downloading = page.waitForEvent("download");
      await action("download-html");
      const downloaded = await downloading;
      assert.match(downloaded.suggestedFilename(), /\.html$/);
      const exported = await streamText(await downloaded.createReadStream());
      assert.match(exported, /default-src 'none'/);
      assert.match(exported, /121,00 Kč/);
      assert.match(exported, /26\/01/);
      assert.doesNotMatch(exported, /<script\b/i);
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
      assert.equal(await page.locator("[data-page=journal]").innerText(), "Interní deník");
      await preview("populated");
      await page.locator("[data-page=bank]").click();
      await wait("table");
      assert.match(await page.locator("thead").innerText(), /Příjem bez DPH/i);
      assert.deepEqual((await page.locator("tbody tr").first().locator("td").allTextContents()).slice(-2), [
        "21,00",
        "0,00",
      ]);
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
      assert.equal(await page.locator("[name=vatStatus]").inputValue(), "non-payer");
      assert.ok(
        await page
          .locator("[data-action=vat-change]")
          .evaluate(
            (button) => button.getBoundingClientRect().width === button.parentElement!.getBoundingClientRect().width,
          ),
      );
      await action("vat-change");
      await fill("vatFrom", "2026-01-01");
      await page.locator("[name=vatChange]").selectOption("non-payer");
      await submit();
      await wait("[name=vatFrom][aria-invalid=true]");
      await fill("vatFrom", "2026-03-01");
      await page.locator("[name=vatChange]").selectOption("identified-person");
      await submit();
      await page.getByText(missingDic).waitFor();
      await page.getByLabel("Odebrat změnu DPH").click();
      assert.equal(await page.locator("[name=vatFrom]").count(), 0);
      await page.getByText("Zrušit", { exact: true }).click();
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
      await action("security");
      await action("close");
      await page.waitForURL(companyDashboard);
      await action("logout");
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
      await page.locator(".company").filter({ hasText: "Pokus, s.r.o." }).waitFor();
      await page.keyboard.press("Control+u");
      await page.locator("[data-company]").filter({ hasText: "Martin Veselý" }).click();
      await page.waitForURL(dashboard);
      await wait(".recent-row");
      await page.locator(".recent-row").first().click();
      await wait(".invoice-row");
      await action("home");
      await action("security");
      await action("backup");
      await wait("[data-action=enroll]");
      await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
      const second = await add();
      await interruptCreation();
      await action("enroll-local");
      await hide();
      assert.equal(passkeyRequests.at(-1), "/api/auth/enroll");
      await action("security");
      await wait(".option");
      assert.equal(await page.locator(".option").count(), 2);
      await page.locator(".option button").first().click();
      await hide();
      await action("security");
      await wait(".option");
      assert.equal(await page.locator(".option").count(), 1);
      await action("codes");
      await wait(".codes");
      const fresh = await page.locator(".codes code").allTextContents();
      assert.notEqual(fresh[0], backup[0]);
      await action("saved");
      await hide();
      await action("logout");
      await action("sign-in");
      await action("recover");
      await confirm(fresh[0]);
      await wait("[data-action=resume]");
      await action("close");
      await hide();
      await action("sign-in");
      await action("sign-in-passkey");
      await hide();
      await action("security");
      await action("cancel-recovery");
      await hide();
      await action("logout");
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
      await action("logout");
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
      await submit();
      await wait(".dashboard");
      await action("vat-settings");
      await page.reload();
      assert.equal(await page.locator("[name=vatFrom]").inputValue(), "2026-03-01");
      assert.equal(await page.locator("[name=vatChange]").inputValue(), "payer");
      await page.getByText("Zrušit", { exact: true }).click();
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
