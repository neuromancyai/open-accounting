import { starterZip } from "../src/templates.js";
import { test } from "node:test";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { verifyBook, openBusiness, law, minor, czk } from "@open-accounting/ontology";
import { createApp } from "../src/index.js";
import { invoiceStats } from "../src/stats.js";
import { apply, AuthSession, Membership, Subject, User, type Database } from "../src/db.js";
import { digest } from "../src/auth.js";
import { testDatabase } from "./fixture.js";

const company = { name: "One", ico: "11111111", dic: "CZ11111111", registry: "KS Brno, C 1", seat: "Brno" };
const sale = {
  number: "26/01",
  kind: "service",
  buyer: { name: "Two", seat: "Praha", dic: "CZ22222222" },
  description: "Test",
  rate: 21,
  unitNet: "100",
  quantity: 1,
  issuedOn: "2026-03-01",
  suppliedOn: "2026-03-01",
  dueOn: "2026-03-15",
} as const;
const mutation = { requestId: "create-01", command: { type: "issue", data: sale } } as const;
const origin = "http://localhost:4321";
const secret = () => randomBytes(32).toString("hex");
function setup(db: Database) {
  const messages: string[] = [];
  const app = createApp({
    db,
    origin,
    send: async (_, subject, text) => {
      messages.push(subject + " " + text);
    },
    search: async ({ name }) => ({
      total: 1,
      next: null,
      matches: [{ ico: "11111111", name, seat: "Brno", kind: "company" }],
    }),
    lookup: async (ico) =>
      ico === "33333333"
        ? { ico, name: "Two", seat: "Brno", kind: "osvc", dic: "CZ33333333", registry: { type: "trade" } }
        : {
            ico,
            name: "One",
            seat: "Brno",
            kind: "company",
            dic: "CZ11111111",
            registry: { type: "commercial", court: "KSBR", section: "C", entry: "1" },
          },
  }).compile();
  function client(token = "") {
    let cookie = "oa_session=" + token;
    return async (path: string, body?: unknown, status = 200, username?: string, from = origin) => {
      const payload = JSON.stringify(body);
      const response = await app.handle(
        new Request(origin + "/api/" + path, {
          method: payload ? "POST" : "GET",
          body: payload,
          headers: {
            cookie,
            origin: from,
            host: "localhost:4321",
            "x-accounting": "1",
            "content-type": "application/json",
            ...(payload ? { "content-length": String(Buffer.byteLength(payload)) } : {}),
            ...(username ? { "x-accounting-user": username } : {}),
          },
        }),
      );
      if (response.headers.get("content-disposition")?.includes("attachment")) {
        assert.equal(response.status, status);
        return Buffer.from(await response.arrayBuffer());
      }
      const data = await response.json();
      if (data.errors) assert.match(response.headers.get("content-type") ?? "", /^application\/problem\+json/);
      assert.equal(response.status, status, JSON.stringify(data).slice(0, 100));
      const set = response.headers.get("set-cookie");
      if (set) {
        assert.match(set, /HttpOnly; SameSite=Strict/);
        cookie = set.split(";")[0];
      }
      return data;
    };
  }
  return { app, messages, client };
}
const integration = process.env.TEST_DATABASE_URL ? test : test.skip;

integration("Elysia assets, origin checks, browser-bound enrollment and single-use challenges", async (t) => {
  const db = await testDatabase();
  t.after(() => db.close());
  const { client, messages, app } = setup(db);
  const a = client(),
    b = client();
  const get = (path: string) => app.handle(new Request(origin + path, { headers: { host: "localhost:4321" } }));
  const stats = await a("stats");
  assert.deepEqual(Object.keys(stats).sort(), ["invoices", "totalCzk", "users", "year"]);
  assert.match(stats.totalCzk, /^\d+\.\d{2}$/);
  assert.equal(
    stats.year,
    Number(new Intl.DateTimeFormat("cs", { year: "numeric", timeZone: "Europe/Prague" }).format()),
  );
  const meta = await a("ontology");
  assert.equal(meta.entities.Dic["x-ontology"].constraints[0].source.section, law.taxId.section);
  assert.equal(meta.entities.Ico["x-ontology"].id, "cz.ico");
  assert.equal(meta.entities.NewCompany["x-ontology"].id, openBusiness.id);
  for (const schema of Object.values<{ "x-ontology": { definition: unknown } }>(meta.entities))
    assert.equal(typeof schema["x-ontology"].definition, "string");
  const html = await (await get("/")).text();
  const files = Array.from(html.matchAll(/"(\/assets\/[^"]+\.(?:css|js))"/g), (m) => m[1]);
  assert.ok(files.some((f) => f.endsWith(".js")));
  assert.ok(!files.some((f) => f.endsWith(".css")));
  assert.ok(!html.includes("APP_NONCE"));
  for (const path of [...files, "/api/catalog", "/api/ontology", "/favicon.svg"])
    assert.equal((await get(path)).status, 200, path);
  for (const path of ["/subjects", "/subjects/"]) {
    const response = await get(path);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), origin + "/");
  }
  for (const path of [
    "/sign-in",
    "/sign-up",
    "/recover",
    "/security",
    "/laws",
    "/subjects/new",
    "/subjects/1/invoices/issued/26%2F01/items",
  ]) {
    const res = await get(path);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get("content-type")!, /text\/html/);
    assert.ok(res.headers.get("content-security-policy")?.includes("nonce-"));
    assert.ok(!(await res.text()).includes("APP_NONCE"));
  }
  for (const path of [
    "/.env",
    "/assets/missing.js",
    "/api/unknown",
    "/login",
    "/register",
    "/demo",
    "/demo/invoices/issued",
  ]) {
    assert.equal((await get(path)).status, 404, path);
  }
  await a("login", { password: "rejected" }, 404);
  await a("auth/sign-options", { action: "sign-in" }, 404);
  await a("auth/sign", {}, 404);
  await a("auth/sign-in/options", { action: "login" }, 400);
  const signIn = await a("auth/sign-in/options", { action: "sign-in" });
  assert.equal(signIn.options.rpId, "localhost");
  assert.equal(signIn.options.userVerification, "required");
  await a("auth/sign-in", {}, 400);
  await a("ares", { ico: company.ico }, 401);
  await a("ares/search", { name: "Test", start: 0 }, 401);
  await a("onboarding", { profile: { firstName: "Eva", lastName: "Nová" } }, 401);
  const entry = { email: secret() + "@example.test", purpose: "sign-up" };
  await a("auth/mail", { ...entry, purpose: "register" }, 400);
  await a("auth/mail", entry, 403, undefined, "https://other.invalid");
  await a("auth/mail", entry);
  const pin = messages[0].match(/\d{8}/)![0];
  await b("auth/confirm", { pin }, 400);
  const step = await a("auth/confirm", { pin });
  assert.equal(step.options.rp.id, "localhost");
  assert.equal(step.options.user.displayName, entry.email);
  assert.equal(step.options.pubKeyCredParams[0].alg, -7);
  assert.equal(step.options.authenticatorSelection.authenticatorAttachment, undefined);
  assert.equal(step.options.authenticatorSelection.userVerification, "required");
  assert.equal(step.options.authenticatorSelection.residentKey, "required");
  await a("auth/confirm", { pin }, 400);
  await a("auth/enroll", {}, 400);
  await a("auth/sign-up", {}, 400);
  assert.equal(await db.em.fork().count(User, { email: entry.email }), 0);
  await b("auth/mail", entry);
  const correct = messages[1].match(/\d{8}/)![0];
  for (let n = 0; n < 5; n++) await b("auth/confirm", { pin: correct === "00000000" ? "11111111" : "00000000" }, 400);
  await b("auth/confirm", { pin: correct }, 400);
});

integration(
  "public statistics count distinct users and both invoice registers across subjects year to date",
  async (t) => {
    const db = await testDatabase();
    t.after(() => db.close());
    const em = db.em.fork();
    await em.begin();
    try {
      const today = "2026-03-01";
      const before = await invoiceStats(em, today);
      const earlier = await invoiceStats(em, "2026-02-28");
      const nextYear = await invoiceStats(em, "2027-01-01");
      const users = [secret(), secret(), secret()].map((id) =>
        em.create(User, { id, email: id + "@example.test", created: Date.now() }),
      );
      const subjects = [secret(), secret()];
      for (const subject of subjects) {
        em.create(Subject, { id: subject, identity: company, year: "2026" });
        for (const user of users) em.create(Membership, { subject, user: user.id, role: "owner" });
      }
      await em.flush();
      for (const subject of subjects) await apply(em, users[0], subject, mutation);
      await apply(em, users[0], subjects[0], mutation);
      await apply(em, users[1], subjects[0], {
        requestId: "small-invoice",
        command: { type: "issue", data: { ...sale, number: "26/02", unitNet: "0.10" } },
      });
      await apply(em, users[2], subjects[0], {
        requestId: "incoming",
        command: {
          type: "receive",
          data: { ...sale, net: "100", supplier: sale.buyer, receivedOn: today, document: "A-12" },
        },
      });
      await apply(em, users[1], subjects[1], {
        requestId: "incoming-later",
        command: {
          type: "receive",
          data: { ...sale, net: "500", supplier: sale.buyer, receivedOn: "2026-03-02", document: "A-13" },
        },
      });
      await apply(em, users[1], subjects[0], {
        requestId: "bank-payment",
        command: {
          type: "settle",
          data: { invoiceId: "invoice/26/01", amount: "50", creditedOn: today, reference: "1" },
        },
      });
      // A repeated request is idempotent and neither register contributes to public totals.
      for (const direction of ["issued", "received"] as const) {
        const advance = {
          requestId: "advance-" + direction,
          command: {
            type: "advance",
            data: {
              direction,
              party: sale.buyer,
              number: "Z-01",
              issuedOn: today,
              dueOn: sale.dueOn,
              description: "Deposit",
              amount: "10000",
              variableSymbol: "123",
              document: "ZP01",
              receivedOn: today,
            },
          },
        } as const;
        const recorded = await apply(em, users[1], subjects[0], advance);
        const repeated = await apply(em, users[1], subjects[0], advance);
        assert.deepEqual(recorded.book.advances, repeated.book.advances);
        assert.equal(repeated.book.advances?.length, direction === "issued" ? 1 : 2);
      }
      assert.deepEqual(await invoiceStats(em, today), {
        year: 2026,
        users: before.users + 3,
        invoices: before.invoices + 4,
        totalCzk: czk(minor(before.totalCzk) + 36312n),
      });
      assert.deepEqual(await invoiceStats(em, "2026-02-28"), earlier);
      assert.deepEqual(await invoiceStats(em, "2027-01-01"), nextYear);
    } finally {
      await em.rollback();
    }
  },
);

integration("MariaDB subject isolation, membership changes, exact postings and restart", async (t) => {
  let db = await testDatabase();
  t.after(() => db.close());
  const { client } = setup(db);
  const em = db.em.fork();
  function identity() {
    const id = secret(),
      token = secret(),
      email = id + "@example.test";
    em.create(User, { id, email, created: Date.now() });
    em.create(AuthSession, {
      id: digest(token),
      user: id,
      expires: Date.now() + 60000,
      activeUntil: Date.now() + 60000,
    });
    return { id, email, token, request: client(token) };
  }
  const alice = identity(),
    bob = identity(),
    owner = alice.request,
    guest = bob.request;
  await em.flush();
  assert.equal((await guest("ares", { ico: company.ico })).ico, company.ico);
  assert.deepEqual((await guest("session")).companies, []);
  assert.equal(
    (await guest("ares/search", { name: "Anna Nová", start: 0 }, 200, bob.email)).matches[0].name,
    "Anna Nová",
  );
  await guest("ares/search", { name: "Anna Nová", start: 0 }, 403, alice.email);
  const profile = { firstName: "Eva", lastName: "Nová" };
  const period = { from: "2026-01-01", regime: "accounting", vatStatus: "payer" };
  const enrollment = { profile, company: { ...company, kind: "company", periods: [period] } };
  await owner("onboarding", enrollment, 403, bob.email);
  await owner("onboarding", { profile }, 409);
  const twoPeriods = [period, { ...period, from: "2026-03-02", vatStatus: "non-payer" }];
  const multi = { ...enrollment.company, periods: twoPeriods };
  assert.equal((await owner("onboarding", { profile, company: multi }, 422)).error, "single-vat-status");
  assert.equal((await owner("companies", multi, 422)).error, "single-vat-status");
  const nameErrors = await owner(
    "onboarding",
    { ...enrollment, profile: { firstName: "   ", lastName: "Nová2" } },
    422,
  );
  assert.deepEqual(nameErrors.errors, [
    { pointer: "/profile/firstName", code: "required-text" },
    { pointer: "/profile/lastName", code: "invalid-profile" },
  ]);
  await owner("onboarding", { ...enrollment, company: { ...enrollment.company, dic: "invalid" } }, 422);
  const rejected = await owner(
    "onboarding",
    { ...enrollment, company: { ...enrollment.company, dic: "DE12345678", ico: "12" } },
    422,
  );
  assert.equal(rejected.status, 422);
  assert.deepEqual(
    rejected.errors.find((issue: { pointer: string }) => issue.pointer === "/company/dic"),
    {
      pointer: "/company/dic",
      ruleId: openBusiness.id,
      constraint: "cz.dic.prefix",
      code: "invalid-dic-prefix",
    },
  );
  assert.equal(rejected.errors.length, 2);
  assert.ok(!JSON.stringify(rejected).includes("DE12345678"));
  await owner("onboarding", { profile, company: { ...company, kind: "company" } }, 400);
  await owner(
    "onboarding",
    {
      profile,
      company: {
        ...enrollment.company,
        periods: [{ ...period, regime: "tax-records" }],
      },
    },
    422,
  );
  const mismatch = await owner(
    "onboarding",
    { ...enrollment, company: { ...enrollment.company, name: "Different", seat: "Wrong", dic: "CZ88888888" } },
    422,
  );
  assert.deepEqual(
    mismatch.errors.map((e: { pointer: string }) => e.pointer),
    ["/company/name", "/company/seat", "/company/dic"],
  );
  assert.equal((await owner("session")).profile, null);
  assert.deepEqual((await owner("session")).companies, []);
  const unavailable = await owner("onboarding", { ...enrollment, plan: "premium" }, 422);
  assert.equal(unavailable.errors[0].pointer, "/plan");
  assert.equal((await owner("session")).profile, null);
  const ready = await owner("onboarding", { ...enrollment, plan: "free" }, 200, alice.email);
  await owner("onboarding", enrollment, 409);
  assert.deepEqual(ready.profile, profile);
  assert.equal(ready.companies.length, 1);
  assert.equal(ready.companies[0].name, company.name);
  const a = ready.companies[0].id;
  const osvc = {
    ...company,
    ico: "33333333",
    dic: "CZ33333333",
    name: "Two",
    kind: "osvc",
    periods: [{ ...period, regime: "undecided" }],
  };
  await owner("companies", { ...osvc, periods: [{ ...period, regime: "simple-accounting" }] }, 422);
  await owner("companies", { ...osvc, kind: "company", periods: [period] }, 422);
  await owner("companies", { ...osvc, seat: "Wrong" }, 422);
  const b = await owner("companies", osvc);
  assert.equal(b.kind, "osvc");
  const base = "companies/" + a + "/",
    other = "companies/" + b.id + "/";
  assert.equal((await owner("session")).companies.length, 2);
  assert.deepEqual((await owner(base + "book")).book.company.registry, {
    type: "commercial",
    court: "KSBR",
    section: "C",
    entry: "1",
  });
  assert.deepEqual((await owner(other + "book")).book.company.registry, { type: "trade" });
  await guest(base + "book", undefined, 403);
  await guest(base + "commands", mutation, 403);
  await owner(base + "members", { username: bob.email, role: "reader" }, 404);
  const grant = em.create(Membership, { subject: a, user: bob.id, role: "reader" });
  await em.flush();
  const legacy = await guest("onboarding", { profile });
  assert.equal(legacy.companies.length, 1);
  assert.equal(legacy.companies[0].role, "reader");
  assert.equal((await guest(base + "book")).role, "reader");
  await guest(base + "commands", mutation, 403);
  const contact = { ...sale.buyer, role: "both" };
  const template = {
    source: null,
    upload: { name: "firma.zip", base64: Buffer.from(starterZip()).toString("base64") },
  };
  await guest(base + "contacts", { contact }, 403);
  await guest(base + "files", template, 403);
  const docs = (await owner(base + "book")).documents;
  await guest(base + "documents", docs, 403);
  const previous = [{ from: period.from, vatStatus: period.vatStatus }];
  const vat = { previous, periods: [...previous, { from: "2026-03-02", vatStatus: "non-payer" }] };
  await guest(base + "vat", vat, 403);
  grant.role = "accountant";
  await em.flush();
  await guest(base + "documents", docs, 403);
  const changed = { ...docs, layout: "modern", series: { ...docs.series, invoice: { prefix: "FV26", first: 8 } } };
  await owner(base + "documents", { ...changed, layout: "other" }, 422);
  await owner(base + "documents", { ...changed, series: { ...docs.series, purchase: docs.series.invoice } }, 422);
  assert.deepEqual((await owner(base + "documents", changed)).documents, changed);
  assert.deepEqual((await owner(other + "book")).documents, docs);
  const declaration = { regime: "tax-records", expenseMethod: "actual" };
  await guest(base + "registration", { type: "trade" }, 403);
  await guest(base + "vat", vat, 403);
  await guest(other + "vat", vat, 403);
  await owner(base + "registration", { type: "trade" }, 422);
  await guest(base + "declaration", declaration, 403);
  await guest(other + "declaration", declaration, 403);
  await owner(base + "declaration", declaration, 422);
  await guest(other + "book", undefined, 403);
  await guest(other + "commands", mutation, 403);
  await guest(base + "commands", mutation, 403, alice.email);
  const state = await guest(base + "commands", mutation, 200, bob.email);
  assert.deepEqual(state.documents, changed);
  assert.equal("documents" in state.book.invoices[0].issuer, false);
  assert.equal(state.book.invoices[0].tax.gross, "121.00");
  assert.deepEqual(await guest(base + "commands", mutation), state);
  await guest(base + "commands", { ...mutation, command: {} }, 409);
  await guest(base + "commands", { ...mutation, requestId: "create-02" }, 422);
  assert.equal((await owner(other + "book")).book.invoices.length, 0);
  await guest(base + "files", template, 403);
  await owner(base + "files", { source: null, upload: { name: "bad.zip", base64: "YWJj" } }, 422);
  const uploaded = await owner(base + "files", template);
  const templateId = uploaded.files[0].id;
  const renderPath = "templates/" + templateId + "/render?invoice=" + encodeURIComponent(state.book.invoices[0].id);
  await owner(other + "files/" + templateId, undefined, 404);
  await owner(other + renderPath, undefined, 404);
  await owner(other + "documents", { ...docs, templateId }, 422);
  const preview = await guest(base + renderPath);
  assert.match(preview.body, /121,00 Kč/);
  assert.match(preview.css, /border-radius/);
  assert.equal((await owner(base + "documents", { ...changed, templateId })).documents.templateId, templateId);
  const previewPath = "templates/" + templateId + "/preview";
  const example = { issuer: company, sale: { ...sale, number: "EXAMPLE-004", unitNet: "125" } };
  await guest(base + previewPath, example, 403);
  await owner(other + previewPath, example, 404);
  await owner(base + previewPath, { ...example, sale: { ...sale, unitNet: "-1" } }, 422);
  const sample = await owner(base + previewPath, example);
  assert.match(sample.body, /EXAMPLE-004/);
  assert.match(sample.body, /151,25/);
  assert.equal((await owner(base + "book")).book.invoices.length, 1);
  const seriesChange = await owner(base + "documents", { series: docs.series });
  assert.equal(seriesChange.documents.templateId, templateId);
  const builtIn = await owner(base + "documents", { layout: "classic" });
  assert.deepEqual(builtIn.documents, docs);
  await owner(base + "documents", { layout: "modern", templateId });
  const changedSeries = await owner(base + "documents", { series: changed.series });
  assert.deepEqual(changedSeries.documents, { ...changed, templateId });
  assert.deepEqual((await owner(base + "documents", { layout: "modern" })).documents, changed);
  const saved = await guest(base + "contacts", { contact });
  const contactId = saved.contacts[0].id;
  const pdf = { name: "příloha.pdf", base64: Buffer.from("%PDF-1.7\n% test\n%%EOF").toString("base64") };
  const attached = {
    requestId: "attach-001",
    pdf,
    command: {
      type: "document",
      data: {
        direction: "received",
        kind: "receipt",
        number: "R-1",
        issuedOn: sale.issuedOn,
        receivedOn: sale.issuedOn,
        description: "Materiál",
        amount: "19.60",
        party: { ...sale.buyer, contactId },
      },
    },
  };
  await owner(other + "commands-with-pdf", attached, 422);
  await owner(base + "commands-with-pdf", { ...attached, pdf: { ...pdf, base64: "YWJj" } }, 422);
  await owner(
    base + "commands-with-pdf",
    { ...mutation, requestId: "attach-002", command: { type: "issue", data: { ...sale, number: "FV2" } }, pdf },
    422,
  );
  assert.equal((await owner(base + "book")).book.supporting.length, 0);
  const recorded = await guest(base + "commands-with-pdf", attached);
  const file = recorded.files.at(-1);
  assert.equal(file.source, "document/received/R-1");
  assert.equal("contents" in file, false);
  assert.equal((await guest(base + "commands-with-pdf", attached)).files.length, 2);
  await guest(base + "commands-with-pdf", { ...attached, pdf: { ...pdf, name: "other.pdf" } }, 409);
  assert.deepEqual(await guest(base + "files/" + file.id), Buffer.from(pdf.base64, "base64"));
  await owner(other + "files/" + file.id, undefined, 404);
  await guest(other + "files/" + file.id, undefined, 403);
  await guest(base + "files", { source: state.book.invoices[0].id, upload: pdf }, 422);
  const edited = await guest(base + "contacts", { id: contactId, contact: { ...contact, name: "Updated" } });
  assert.equal(edited.contacts[0].name, "Updated");
  assert.equal(edited.book.supporting[0].party.name, contact.name);
  assert.equal((await owner(other + "book")).contacts.length, 0);
  const receipt = (amount: string, reference: string) => ({
    requestId: "payment-" + reference,
    command: {
      type: "settle",
      data: {
        invoiceId: state.book.invoices[0].id,
        amount,
        reference,
        creditedOn: "2026-04-01",
      },
    },
  });
  await owner(other + "commands", receipt("10", "1"), 422);
  await owner(other + "commands", mutation);
  const updated = await owner(other + "registration", { type: "other", description: "Zvláštní evidence" });
  assert.equal(updated.book.company.registry.type, "other");
  assert.equal(updated.book.invoices[0].issuer.registry.type, "trade");
  const resolved = await owner(other + "declaration", declaration);
  assert.deepEqual(resolved.book.company.periods, [{ ...period, ...declaration }]);
  assert.equal(verifyBook.run(resolved.book).invoices, 1);
  await owner(other + "declaration", { regime: "accounting" }, 422);
  await guest(base + "commands", receipt("122", "1"), 422);
  await guest(base + "commands", receipt("50", "1"));
  await owner(base + "commands", receipt("71.01", "2"), 422);
  await owner(base + "commands", receipt("71", "2"));
  await owner(base + "commands", {
    requestId: "received-1",
    command: {
      type: "receive",
      data: { ...sale, net: "100", supplier: sale.buyer, receivedOn: "2026-03-04", document: "A-12" },
    },
  });
  assert.equal((await guest(base + "book")).book.receipts.length, 2);
  assert.equal(
    (await owner(base + "vat", { previous, periods: [{ from: period.from, vatStatus: "non-payer" }] }, 422)).error,
    "invoiced-vat-status",
  );
  await owner(base + "vat", { ...vat, dic: "CZ11111111" }, 422);
  const revised = await owner(base + "vat", vat);
  assert.deepEqual(revised.book.company.periods, twoPeriods);
  assert.equal((await owner(base + "vat", vat, 422)).error, "stale-vat-history");
  assert.equal((await owner(other + "book")).book.receipts.length, 0);
  await em.remove(grant).flush();
  await guest(base + "book", undefined, 403);
  await guest("logout", {});
  await client(bob.token)("session", undefined, 401);
  await db.close();
  db = await testDatabase();
  const restored = await setup(db).client(alice.token)(base + "book");
  assert.deepEqual(restored.book.company.periods, twoPeriods);
  const again = await setup(db).client(alice.token)(other + "book");
  assert.deepEqual(again.book.company.periods, resolved.book.company.periods);
  assert.deepEqual(restored.documents, changed);
  assert.deepEqual(verifyBook.run(restored.book), { invoices: 1, receipts: 2, purchases: 1 });
});
