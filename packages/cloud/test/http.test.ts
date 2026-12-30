import { runImport } from "../src/imports.js";
import { runRecognition } from "../src/recognition.js";
import { compareRecognition, createRecognizer } from "@open-accounting/intelligence";
import { AgentRow, JobRow, RecognitionRow, TaskLog, TaskRow } from "../src/workTables.js";
import { builtinTemplate, templateZip } from "@open-accounting/render";
import { test } from "node:test";
import { randomBytes, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { verifyBook, openBusiness, law, minor, czk, evidenceUsage } from "@open-accounting/ontology";
import { createApp } from "../src/index.js";
import { publicStats } from "../src/stats.js";
import {
  apply,
  AuthSession,
  Membership,
  Subject,
  User,
  FileRow,
  backfillReceivedFiles,
  type Database,
} from "../src/db.js";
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
    vatLookup: async (dic) => ({ dic, type: "not-found", generatedOn: "2026-01-01", accounts: [] }),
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
  function client(token = "", bearer?: string) {
    let cookie = "oa_session=" + token;
    return async (path: string, body?: unknown, status = 200, username?: string, from = origin) => {
      const payload = JSON.stringify(body);
      const response = await app.handle(
        new Request(origin + "/api/" + path, {
          method: payload ? "POST" : "GET",
          body: payload,
          headers: {
            cookie,
            ...(bearer ? { authorization: "Bearer " + bearer } : {}),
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
      if (response.headers.get("content-type")?.startsWith("text/html")) {
        assert.equal(response.status, status);
        return response.text();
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

integration(
  "Podklady preserves model output across manual revisions and derives sorting from actual use",
  async (t) => {
    const db = await testDatabase();
    t.after(() => db.close());
    const { client } = setup(db);
    const em = db.em.fork();
    const subject = secret(),
      other = secret();
    for (const id of [subject, other]) em.create(Subject, { id, identity: company, year: "2026" });
    function member(role: "owner" | "reader") {
      const user = secret(),
        token = secret();
      em.create(User, { id: user, email: user + "@example.test", created: Date.now() });
      em.create(AuthSession, { id: digest(token), user, expires: Date.now() + 60000, activeUntil: Date.now() + 60000 });
      em.create(Membership, { subject, user, role });
      if (role === "owner") em.create(Membership, { subject: other, user, role });
      return { user, call: client(token) };
    }
    const { user, call } = member("owner");
    const reader = member("reader").call;
    await em.flush();
    const base = "companies/" + subject + "/";
    const outside = "companies/" + other + "/";
    const requestId = randomUUID();
    const upload = { name: "scan.pdf", base64: Buffer.from("%PDF-1.7\n% test\n%%EOF").toString("base64") };
    const inbox = await call(base + "intake", { requestId, upload });
    await call(base + "intake", { requestId, upload });
    const file = inbox.artifacts[0].id;
    const lookup = () => call(base + "library");
    const retry = "library/" + file + "/recognize";
    assert.deepEqual((await lookup()).recognition, { [file]: { status: "queued" } });
    await reader(outside + "library", undefined, 403);
    await reader(base + retry, {}, 403);
    await call(outside + retry, {}, 404);
    assert.deepEqual((await call(outside + "library")).recognition, {});
    const transcription = {
      kind: "invoice",
      seller: "00123456",
      amount: "12.00",
      lines: [{ description: "Test" }],
    } as const;
    const receive = {
      requestId: randomUUID(),
      evidenceId: requestId,
      command: {
        type: "receive",
        data: {
          number: "PF-1",
          document: "S-1",
          supplier: { name: "Two", seat: "Praha", ico: transcription.seller, dic: "" },
          description: "Test",
          issuedOn: sale.issuedOn,
          suppliedOn: sale.suppliedOn,
          receivedOn: sale.issuedOn,
          dueOn: sale.dueOn,
          net: transcription.amount,
          rate: null,
        },
      },
    };
    assert.equal((await call(base + "commands", receive, 422)).error, "recognition-pending");
    await call(outside + "commands", receive, 422);
    await reader(base + "commands", receive, 403);
    const revise = (revision: number, kind: string, expected = 200) =>
      call(base + "evidence", {
        requestId: randomUUID(),
        revision,
        action: { type: "correct", document: requestId, changes: { kind }, files: [file] },
      }, expected);
    assert.equal((await revise(1, "order", 422)).error, "recognition-pending");
    let calls = 0;
    const process = () =>
      runRecognition(
        db,
        async (input) => {
          calls++;
          assert.equal(input.contents.toString("base64"), upload.base64);
          assert.equal((await lookup()).recognition[file].status, "processing");
          assert.equal((await revise(1, "order", 422)).error, "recognition-pending");
          const data = { ...transcription, lines: [...transcription.lines] };
          return compareRecognition(data, data);
        },
        subject,
      );
    assert.deepEqual((await Promise.all([process(), process()])).sort(), [false, true]);
    assert.equal(calls, 1);
    const proposal = (await reader(base + "library")).recognition[file];
    assert.equal(proposal.method, "ai");
    assert.deepEqual(proposal.comparison, {
      type: "successful",
      passes: [transcription, transcription],
      consensus: transcription,
      differences: [],
    });
    assert.ok(!("data" in proposal));
    const ready = await call(base + "evidence");
    assert.deepEqual(ready.documents[0].data, transcription);
    assert.equal(ready.history.length, 1);
    assert.equal((await revise(1, "order")).documents[0].data.kind, "order");
    const corrected = await revise(2, "delivery-note");
    assert.equal(corrected.history[2].actor, user);
    assert.deepEqual(corrected.history[1].action.changes, { kind: "order" });
    assert.equal(corrected.documents[0].data.kind, "delivery-note");
    assert.deepEqual(corrected.documents[0].data.lines, transcription.lines);
    assert.deepEqual((await lookup()).recognition[file], proposal);
    await call(base + retry, {}, 409);
    assert.equal((await call(base + "book")).book.purchases.length, 0);
    const usage = async () => evidenceUsage(corrected, await lookup()).get(requestId)!;
    assert.equal((await usage()).sorted, false);
    const { task } = await call(base + "tasks", { type: "open", requestId: randomUUID(), sources: [requestId] });
    assert.deepEqual((await usage()).tasks, [{ id: task.id, number: task.number }]);
    const act = async (type: string, revision: number, outcome?: string) =>
      (await call(base + "tasks", { type, id: task.id, requestId: randomUUID(), revision, outcome })).task;
    const cancelled = await act("close", task.revision, "cancelled");
    assert.equal((await usage()).sorted, false);
    const reopened = await act("reopen", cancelled.revision);
    const done = await act("close", reopened.revision, "done");
    assert.equal((await usage()).sorted, true);
    await act("delete", done.revision);
    assert.equal((await usage()).sorted, false);

    const second = await call(base + "intake", { requestId: randomUUID(), upload });
    const secondFile = second.artifacts.at(-1).id;
    const retrySecond = () => call(base + "library/" + secondFile + "/recognize", {});
    await runRecognition(db, async () => ({ type: "unconfigured" }), subject);
    assert.deepEqual((await lookup()).recognition[secondFile], { status: "unconfigured" });
    const attempts: string[] = [];
    const model = createRecognizer(
      { OPENAI_API_KEY: "test-key" },
      async (_, options) => {
        const step = JSON.parse(String(options?.body)).response_format.json_schema.name;
        attempts.push(step);
        if (attempts.length === 2) return new Response("sensitive provider message", { status: 400 });
        const content = JSON.stringify(step === "classification" ? { kind: "invoice" } : transcription);
        return Response.json({ choices: [{ message: { content }, finish_reason: "stop" }] });
      },
    );
    await retrySecond();
    await runRecognition(db, model, subject);
    const failure = (await lookup()).recognition[secondFile];
    assert.deepEqual(failure, { status: "failed" });
    await retrySecond();
    await runRecognition(db, model, subject);
    const success = (await lookup()).recognition[secondFile];
    assert.deepEqual(attempts, ["classification", "extraction", "classification", "extraction", "classification", "extraction"]);
    assert.ok(!("classification" in success));
    assert.deepEqual(success.comparison, proposal.comparison);
    assert.equal(await em.count(RecognitionRow, { subject }), 2);

    // Saving a financial record from an intake scan consumes its document ID, never a new PDF.
    const evidenceId = second.documents.at(-1).id;
    const fromScan = { ...receive, evidenceId };
    await call(base + "commands", receive, 422); // First document was corrected to a delivery note.
    await call(base + "commands", { ...fromScan, supplyId: randomUUID() }, 422);
    await call(base + "commands-with-pdf", { ...fromScan, pdf: upload }, 422);
    await call(base + "commands", { ...fromScan, evidenceId: secondFile }, 422);
    assert.equal((await call(base + "book")).book.purchases.length, 0);
    const saved = await call(base + "commands", fromScan);
    assert.deepEqual(await call(base + "commands", fromScan), saved);
    await call(base + "commands", receive, 409);
    assert.equal(saved.book.purchases.length, 1);
    assert.deepEqual(saved.files, []);
    const linked = await call(base + "evidence");
    const target = { type: "record", id: saved.book.purchases[0].id };
    assert.equal(linked.history.length, second.history.length + 1);
    assert.deepEqual(linked.history.at(-1).action, { type: "link", document: evidenceId, target });
    assert.deepEqual(linked.documents.at(-1).links, [target]);
    assert.deepEqual(linked.artifacts, second.artifacts);
    const library = await lookup();
    assert.deepEqual(library.recognition[secondFile], success);
    const snapshot = (await call(base + "work/" + library.changes[evidenceId][0].id)).work.snapshot;
    assert.equal(snapshot.immediate, true);
    assert.equal(snapshot.change.operations[0].command.evidenceId, evidenceId);
    assert.deepEqual(snapshot.preview.effects.map((effect: { kind: string }) => effect.kind), ["receive", "link"]);
    await call(base + "commands", {
      ...fromScan,
      requestId: randomUUID(),
      command: { ...receive.command, data: { ...receive.command.data, number: "PF-2", document: "S-2" } },
    }, 422);
    assert.deepEqual(await call(base + "book"), saved);
    assert.deepEqual(await call(base + "evidence"), linked);

    const purchase = await call(base + "commands", {
      requestId: randomUUID(),
      command: {
        type: "document",
        data: {
          direction: "received",
          kind: "receipt",
          number: "R-1",
          issuedOn: sale.issuedOn,
          receivedOn: sale.issuedOn,
          description: "Test",
          amount: "15.00",
          party: sale.buyer,
        },
      },
    });
    const source = purchase.book.supporting[0].id;
    const attached = await call(base + "files", { source, upload });
    const stored = attached.files.at(-1);
    assert.equal((await lookup()).recognition[stored.id].status, "queued");
    const legacy = randomUUID();
    const contents = Buffer.from(upload.base64, "base64");
    em.create(FileRow, { id: legacy, subject, name: "legacy.pdf", contents, size: contents.length, source });
    await em.flush();
    await backfillReceivedFiles(db.em.fork());
    await backfillReceivedFiles(db.em.fork());
    const migrated = await call(base + "evidence");
    assert.equal(migrated.documents.length, 4);
    assert.equal(migrated.documents.at(-1).attachedTo, source);
    assert.equal(migrated.history.at(-1).actor, "system:backfill");
    assert.equal((await lookup()).recognition[legacy], undefined);
    await call(base + "library/" + legacy + "/recognize", {});
    assert.equal((await lookup()).recognition[legacy].status, "queued");
  },
);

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
  assert.equal(meta.entities.RecognitionData["x-ontology"].id, "cz.evidence.recognition");
  assert.ok(meta.entities.RecognitionData.properties.kind.enum.includes("invoice"));
  assert.equal(meta.entities.RecognitionData.properties.bankAccount.type, "string");
  assert.ok(!meta.entities.RecognitionData.required.includes("bankAccount"));
  assert.equal(meta.entities.Purchase.properties.bankAccount["x-ontology"].id, "cz.document.bank-account");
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
    "/laws",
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
  "public statistics count signed-in users independently of both invoice registers in the Prague year",
  async (t) => {
    const db = await testDatabase();
    t.after(() => db.close());
    const em = db.em.fork();
    await em.begin();
    try {
      const today = "2026-03-01";
      const now = Date.parse(today);
      const newYear = Date.parse("2025-12-31T23:00:00Z");
      const nextYear = Date.parse("2026-12-31T23:00:00Z");
      const before = await publicStats(em, now);
      const earlier = await publicStats(em, Date.parse("2026-02-28"));
      const later = await publicStats(em, nextYear);
      const users = [newYear, newYear - 1, null, now].map((lastLoginAt) => {
        const id = secret();
        return em.create(User, { id, email: id + "@example.test", created: newYear - 1, lastLoginAt });
      });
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
      // The fourth user signed in without recording any invoices.
      assert.deepEqual(await publicStats(em, now), {
        year: 2026,
        users: before.users + 2,
        invoices: before.invoices + 4,
        totalCzk: czk(minor(before.totalCzk) + 36312n),
      });
      assert.deepEqual(await publicStats(em, Date.parse("2026-02-28")), { ...earlier, users: earlier.users + 1 });
      assert.deepEqual(await publicStats(em, nextYear), later);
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
  const openingVat = { from: null, vatStatus: "payer", vatFilingPeriod: "monthly" };
  const period = { ...openingVat, regime: "accounting" };
  const enrollment = { profile, company: { ...company, kind: "company", periods: [period] } };
  await owner("onboarding", enrollment, 403, bob.email);
  await owner("onboarding", { profile }, 409);
  const twoPeriods = [period, { regime: period.regime, from: "2026-03-02", vatStatus: "non-payer" }];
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
  for (const plan of ["personal", "enterprise"]) {
    const unavailable = await owner("onboarding", { ...enrollment, plan }, 422);
    assert.equal(unavailable.errors[0].pointer, "/plan");
  }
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
  const raw = {
    requestId: randomUUID(),
    upload: { name: "scan.pdf", base64: Buffer.from("unreadable").toString("base64") },
  };
  await guest(base + "intake", raw, 403);
  await guest(other + "evidence", undefined, 403);
  const original = await owner(base + "book");
  const inbox = await owner(base + "intake", raw);
  assert.equal(inbox.documents[0].data.kind, "unknown");
  assert.equal(inbox.history[0].actor, alice.id);
  assert.deepEqual(await owner(base + "intake", raw), inbox);
  assert.deepEqual(await guest(base + "evidence"), inbox);
  assert.deepEqual(await owner(base + "book"), original);
  const artifact = inbox.artifacts[0].id;
  assert.equal((await guest(base + "files/" + artifact)).toString(), "unreadable");
  await owner(other + "files/" + artifact, undefined, 404);
  const capture = {
    requestId: randomUUID(),
    revision: 0,
    action: { type: "capture", data: { kind: "invoice", date: "??", amount: "?" }, files: [artifact] },
  };
  await owner(other + "evidence", capture, 422);
  await owner(base + "evidence", capture, 409);
  await guest(base + "evidence", { ...capture, revision: 1 }, 403);
  await owner(base + "evidence", { ...capture, revision: 1, actor: bob.id }, 422);
  const contact = sale.buyer;
  const template = {
    source: null,
    upload: { name: "firma.zip", base64: Buffer.from(templateZip(builtinTemplate("classic"))).toString("base64") },
  };
  await guest(base + "contacts", { contact }, 403);
  await guest(base + "files", template, 403);
  const docs = (await owner(base + "book")).documents;
  await guest(base + "documents", docs, 403);
  const previous = [openingVat];
  const vat = { previous, periods: [...previous, { from: "2026-03-02", vatStatus: "non-payer" }] };
  await guest(base + "vat", vat, 403);
  grant.role = "accountant";
  await em.flush();
  await guest(base + "documents", docs, 403);
  const withInvoiceVersion = (series: typeof docs.series, version: number) =>
    [{ ...series[0], version }, ...series.slice(1)];
  const edit = { ...docs, layout: "modern", series: [{ ...docs.series[0], template: "FV{YY}{N:5}", first: 8 }, ...docs.series.slice(1)] };
  await owner(base + "documents", { ...edit, layout: "other" }, 422);
  await owner(base + "documents", { ...edit, series: [...docs.series, docs.series[0]] }, 422);
  const changed = { ...edit, series: withInvoiceVersion(edit.series, 2) };
  assert.deepEqual((await owner(base + "documents", edit)).documents, changed);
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
  assert.equal((await guest(base + "evidence", { ...capture, revision: 1 }, 422)).error, "recognition-pending");
  await runRecognition(db, createRecognizer({}), a);
  const classified = await guest(base + "evidence", { ...capture, revision: 1 });
  assert.equal(classified.documents[1].data.date, "??");
  const proposal = randomUUID();
  await guest(base + "evidence", {
    requestId: proposal,
    revision: 2,
    action: {
      type: "propose",
      document: capture.requestId,
      target: { type: "record", id: state.book.invoices[0].id },
      reason: "scan",
    },
  });
  const accepted = await owner(base + "evidence", {
    requestId: randomUUID(),
    revision: 3,
    action: { type: "decide", proposal, accept: true },
  });
  assert.equal(accepted.documents[1].links[0].id, state.book.invoices[0].id);
  assert.equal(accepted.history[2].actor, bob.id);
  assert.equal(accepted.history[3].actor, alice.id);
  assert.deepEqual((await guest(base + "book")).book, state.book);
  assert.deepEqual(await guest(base + "commands", mutation), state);
  await guest(base + "commands", { ...mutation, command: {} }, 409);
  await guest(base + "commands", { ...mutation, requestId: "create-02" }, 422);
  assert.equal((await owner(other + "book")).book.invoices.length, 0);
  await guest(base + "files", template, 403);
  await owner(base + "files", { source: null, upload: { name: "bad.zip", base64: "YWJj" } }, 422);
  const uploaded = await owner(base + "files", template);
  const templateId = uploaded.files[0].id;
  await owner(other + "files/" + templateId, undefined, 404);
  await owner(other + "documents", { ...docs, templateId }, 422);
  const example = { invoice: state.book.invoices[0] };
  const previewPath = "templates/" + templateId + "/preview.html";
  await guest(other + "templates/classic/preview.html", example, 403);
  await owner(other + previewPath, example, 404);
  await owner(other + "templates/" + templateId + "/preview.pdf", example, 404);
  await owner(base + previewPath, { ...example, remaining: "-1" }, 422);
  const sample = await owner(base + previewPath, example);
  assert.match(sample, /121,00/);
  assert.match(sample, /href="style.css"/);
  assert.equal((await owner(base + "documents", { ...changed, templateId })).documents.templateId, templateId);
  const preview = await guest(base + previewPath, example);
  assert.match(preview, /121,00/);
  assert.equal((await owner(base + "book")).book.invoices.length, 1);
  await owner(base + "documents", { series: docs.series }, 409);
  const seriesChange = await owner(base + "documents", { series: withInvoiceVersion(docs.series, 2) });
  assert.equal(seriesChange.documents.templateId, templateId);
  const builtIn = await owner(base + "documents", { layout: "classic" });
  assert.deepEqual(builtIn.documents, { ...docs, series: withInvoiceVersion(docs.series, 3) });
  await owner(base + "documents", { layout: "modern", templateId });
  const changedSeries = await owner(base + "documents", { series: withInvoiceVersion(changed.series, 3) });
  const latest = { ...changed, series: withInvoiceVersion(changed.series, 4) };
  assert.deepEqual(changedSeries.documents, { ...latest, templateId });
  assert.deepEqual((await owner(base + "documents", { layout: "modern" })).documents, latest);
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
  const withAttachment = await guest(base + "evidence");
  assert.equal(withAttachment.history.length, accepted.history.length + 1);
  assert.equal(withAttachment.documents.at(-1).attachedTo, file.source);
  assert.deepEqual(withAttachment.documents.at(-1).files, [file.id]);
  const library = await guest(base + "library");
  assert.equal(library.recognition[file.id].status, "queued");
  assert.equal(library.recognition[templateId], undefined);
  await owner(base + "library/" + templateId + "/recognize", {}, 404);
  assert.equal(evidenceUsage(withAttachment, library).get(file.id)?.sorted, true);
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
  assert.deepEqual(await setup(db).client(alice.token)(base + "evidence"), withAttachment);
  const restored = await setup(db).client(alice.token)(base + "book");
  assert.deepEqual(restored.book.company.periods, twoPeriods);
  const again = await setup(db).client(alice.token)(other + "book");
  assert.deepEqual(again.book.company.periods, resolved.book.company.periods);
  assert.deepEqual(restored.documents, latest);
  assert.deepEqual(verifyBook.run(restored.book), { invoices: 1, receipts: 2, purchases: 1 });
  const active = setup(db).client(alice.token);
  const supplyId = randomUUID();
  const line = { description: "Test", unitNet: "100", quantity: 1 };
  const event = {
    kind: "supply",
    number: "P1",
    seller: "22222222",
    buyer: company.ico,
    date: sale.suppliedOn,
    lines: [{ ...line, kind: "service" }],
  };
  const create = { requestId: supplyId, revision: withAttachment.history.length, action: { type: "register", event } };
  const [first, second] = await Promise.all([active(base + "evidence", create), active(base + "evidence", create)]);
  assert.deepEqual(first, second);
  const receive = {
    requestId: "purchase-from-supply",
    supplyId,
    command: {
      type: "receive",
      data: {
        ...sale,
        number: "P-2",
        net: "100",
        supplier: { ...sale.buyer, ico: event.seller },
        receivedOn: "2026-03-01",
        document: "A-13",
        lines: [line],
      },
    },
  };
  await active(base + "commands", { ...receive, supplyId: randomUUID() }, 422);
  await active(
    base + "commands",
    {
      ...receive,
      command: {
        ...receive.command,
        data: { ...receive.command.data, lines: [{ ...line, unitNet: "50", quantity: 2 }] },
      },
    },
    422,
  );
  assert.deepEqual((await active(base + "book")).book, restored.book);
  assert.deepEqual(await active(base + "evidence"), first);
  const purchaseFromSupply = await active(base + "commands", receive);
  assert.equal(purchaseFromSupply.book.purchases.length, 2);
  assert.deepEqual(await active(base + "commands", receive), purchaseFromSupply);
  const result = await active(base + "evidence");
  const document = result.documents.at(-1);
  assert.equal(document.generatedFrom, supplyId);
  assert.equal(document.data.number, "A-13");
  assert.equal(document.links[1].id, purchaseFromSupply.book.purchases.at(-1).id);
  await active(
    base + "commands",
    {
      ...receive,
      requestId: "another-purchase",
      command: { ...receive.command, data: { ...receive.command.data, document: "A-14", number: "P-3" } },
    },
    422,
  );
  assert.deepEqual((await active(base + "book")).book, purchaseFromSupply.book);
});

integration("task numbers, filters and activity counts are scoped to a subject before pagination", async (t) => {
  const db = await testDatabase();
  t.after(() => db.close());
  const em = db.em.fork();
  const user = secret(),
    token = secret(),
    subject = secret(),
    other = secret();
  const expires = Date.now() + 60000;
  em.create(User, { id: user, email: user + "@example.test", created: Date.now() });
  em.create(AuthSession, { id: digest(token), user, expires, activeUntil: expires });
  for (const id of [subject, other]) {
    em.create(Subject, { id, identity: company, year: "2026" });
    em.create(Membership, { subject: id, user, role: "owner" });
  }
  await em.flush();
  const { client } = setup(db);
  const call = client(token);
  const base = "companies/" + subject + "/";
  const tasks = base + "tasks";
  const { agent, token: key } = await call(base + "agents", { type: "create", name: "Test" });
  const bot = client("", key);
  const review = randomUUID();
  const open = { type: "open", requestId: review, text: "Kontrola" };
  assert.equal((await call(tasks, open)).task.number, 1);
  await bot(base + "agent/tasks", { type: "claim", id: review, revision: 1, requestId: randomUUID() });
  const comment = { type: "comment", id: review, requestId: randomUUID(), text: "Hotovo" };
  await call(tasks, comment);
  await call(tasks, { type: "review", id: review, requestId: randomUUID(), revision: 3 });
  assert.equal((await call(tasks + "/" + review)).task.number, 1);
  const second = "companies/" + other + "/tasks";
  assert.equal((await call(second, open)).task.number, 1);
  await call(second, comment);
  assert.equal((await call(second, open)).task.number, 1);
  const done = randomUUID();
  assert.equal((await call(tasks, { ...open, requestId: done })).task.number, 2);
  await call(tasks, { type: "close", id: done, requestId: randomUUID(), revision: 1 });
  const first = randomUUID();
  await bot(base + "agent/tasks", { ...open, requestId: first });
  for (let i = 0; i < 30; i++) await call(tasks, { ...open, requestId: randomUUID() });

  // Mix current and legacy snapshots in one subject, including an actor found only on a deleted task.
  const active = await em.findOneOrFail(TaskRow, { subject, id: review });
  const claimed = active.data.assignees?.[0] ?? active.data.assignee;
  assert.ok(claimed && claimed.id === agent.id);
  active.data = { ...active.data, assignees: [active.data.author, claimed] };
  delete active.data.assignee;
  const old = await em.findOneOrFail(TaskRow, { subject, id: done });
  const formerId = secret();
  const former = { ...old.data.author, id: formerId, user: formerId, name: "Dřívější člen" };
  old.data = { ...old.data, assignee: former };
  delete old.data.assignees;
  const hidden = { ...claimed, id: randomUUID(), name: "Skrytý agent" };
  const removed = randomUUID();
  em.create(TaskRow, {
    subject,
    id: removed,
    taskNumber: 34,
    closed: false,
    updated: Date.now(),
    data: { ...active.data, id: removed, author: hidden, assignees: [hidden], deletedAt: Date.now() },
  });
  await em.flush();

  const list = await call(tasks);
  assert.deepEqual(list.counts, { open: 31, active: 1, closed: 1 });
  assert.equal(list.count, 32);
  assert.equal(list.rows.length, 30);
  assert.equal(list.authors.length, 2);
  assert.equal(list.assignees.length, 3);
  assert.deepEqual(new Set(list.assignees.map((a: { id: string }) => a.id)), new Set([user, agent.id, formerId]));
  assert.equal((await call(tasks + "?closed=false")).count, 32);
  assert.equal((await call(tasks + "?closed=true")).rows[0].id, done);
  assert.equal((await call(tasks + "?status=open&page=1")).rows.length, 1);
  const authored = await call(tasks + "?author=agent:" + agent.id + "&assignee=unassigned");
  assert.equal(authored.count, 1);
  assert.equal(authored.rows[0].id, first);
  assert.equal(authored.rows[0].number, 3);
  assert.deepEqual(authored.rows[0].assignees, []);
  assert.deepEqual((await call(tasks + "?assignee=unassigned")).counts, { open: 31, active: 0, closed: 0 });
  const assigned = await call(tasks + "?status=active&author=user:" + user + "&assignee=agent:" + agent.id);
  assert.deepEqual(assigned.counts, { open: 0, active: 1, closed: 0 });
  assert.equal(assigned.rows[0].id, review);
  assert.equal(assigned.rows[0].number, 1);
  assert.equal(assigned.rows[0].description, "Kontrola");
  assert.equal(assigned.rows[0].comments, 1);
  assert.deepEqual(assigned.rows[0].assignees, [active.data.author, claimed]);
  assert.deepEqual((await call(tasks + "?assignee=user:" + user)).rows, assigned.rows);
  assert.equal((await call(tasks + "?assignee=user:" + agent.id)).count, 0);
  const legacy = await call(tasks + "?status=closed&assignee=user:" + formerId);
  assert.equal(legacy.count, 1);
  assert.equal(legacy.rows[0].number, 2);
  assert.deepEqual(legacy.rows[0].assignees, [former]);
  assert.equal(legacy.rows[0].assignee, undefined);
  assert.equal((await call(second)).rows[0].comments, 1);
  await call(tasks + "?assignee=unknown", undefined, 422);
  await call(tasks + "?status=closed&closed=true", undefined, 422);

  // Concurrent opens take distinct numbers. Removing the highest one must not free it for reuse.
  const create = () => call(second, { ...open, requestId: randomUUID() });
  const pair = await Promise.all([create(), create()]);
  pair.sort((a, b) => a.task.number - b.task.number);
  assert.deepEqual(
    pair.map(({ task }) => task.number),
    [2, 3],
  );
  await call(second, { type: "delete", id: pair[1].task.id, requestId: randomUUID(), revision: 1 });
  assert.equal((await create()).task.number, 4);
});

integration("collaborative work, stale approvals, agent policy and checkpointed import", async (t) => {
  const db = await testDatabase();
  t.after(() => db.close());
  const { client } = setup(db);
  const em = db.em.fork(),
    id = secret(),
    other = secret();
  for (const subject of [id, other]) em.create(Subject, { id: subject, identity: company, year: "2026" });
  function member(role: "owner" | "accountant" | "reader") {
    const user = secret(),
      token = secret();
    em.create(User, { id: user, email: user + "@example.test", created: Date.now() });
    em.create(AuthSession, { id: digest(token), user, expires: Date.now() + 60000, activeUntil: Date.now() + 60000 });
    em.create(Membership, { subject: id, user, role });
    return { user, request: client(token) };
  }
  const owner = member("owner"),
    worker = member("accountant"),
    reader = member("reader");
  await em.flush();
  const base = "companies/" + id + "/",
    call = owner.request;
  const contact = { ...sale.buyer, ico: "22222222" };
  const key = randomUUID();
  const change = { title: "Test", sources: [], operations: [{ id: key, command: { type: "contact", data: contact } }] };
  const start = { type: "start", id: randomUUID(), change };
  await reader.request(base + "work", start, 403);
  const draft = await worker.request(base + "work", start);
  assert.equal(draft.projection.workspace.contacts[0].id, key);
  assert.equal((await call(base + "book")).contacts.length, 0);
  const draftId = start.id;
  const op = {
    id: randomUUID(),
    dependsOn: [key],
    command: { type: "issue", data: { ...sale, buyer: { ...sale.buyer, contactId: key } } },
  };
  const append = { type: "append", id: draftId, revision: 1, operation: op };
  const staged = await call(base + "work", append);
  assert.equal(staged.work.revision, 2);
  assert.equal(staged.preview.effects[1].after.tax.gross, "121.00");
  assert.equal((await call(base + "book")).book.invoices.length, 0);
  await call(base + "work", { ...append, operation: { ...op, id: randomUUID() } }, 409);
  await worker.request(base + "work", { type: "submit", id: draftId, revision: 2 });
  const commit = { type: "commit", id: draftId, revision: 3 };
  const done = await call(base + "work", commit);
  assert.equal(done.work.phase, "committed");
  assert.equal(done.history.length, 4);
  assert.equal(done.history[3].actor.id, worker.user);
  assert.equal(done.history[0].actor.id, owner.user);
  assert.equal((await call(base + "work/" + draftId + "?revision=1")).work.count, 1);
  assert.equal((await call(base + "work", commit)).work.revision, 4);
  assert.equal((await call(base + "book")).book.invoices.length, 1);
  const update = {
    type: "start",
    id: randomUUID(),
    change: {
      ...change,
      operations: [
        { id: randomUUID(), command: { type: "contact", id: key, data: { ...contact, name: "Replacement" } } },
      ],
    },
  };
  await call(base + "work", update);
  await worker.request(base + "contacts", { id: key, contact: { ...contact, name: "Concurrent" } });
  await call(base + "work", { type: "commit", id: update.id, revision: 1 }, 409);
  assert.equal((await call(base + "work/" + update.id)).changed, true);
  await call(base + "work", { type: "refresh", id: update.id, revision: 1 });
  await call(base + "work", { type: "commit", id: update.id, revision: 2 });
  assert.equal((await call(base + "book")).contacts[0].name, "Replacement");
  const instant = (await call(base + "work?phase=committed")).rows.find(
    (w: { subjectLabel?: string }) => w.subjectLabel === "Concurrent",
  );
  const history = await call(base + "work/" + instant.id);
  assert.equal(history.work.snapshot.change.operations[0].command.type, "contact");
  assert.equal(history.work.snapshot.preview.effects[0].before.name, contact.name);
  const agent = await call(base + "agents", { type: "create", name: "Test processor" });
  const bot = client("", agent.token);
  await worker.request(base + "agents", { type: "mode", id: agent.agent.id, automatic: true }, 403);
  const offer = () => ({
    id: randomUUID(),
    change: {
      title: "Test",
      sources: [],
      operations: [
        {
          id: randomUUID(),
          command: { type: "evidence", data: { type: "capture", data: { kind: "unknown" }, files: [] } },
        },
      ],
    },
  });
  await bot("companies/" + other + "/agent", offer(), 401);
  const taskId = randomUUID();
  const opened = await call(base + "tasks", { type: "open", requestId: taskId, text: "Deduplikuj sklad" });
  assert.equal(opened.task.status, "open");
  assert.deepEqual(opened.task.assignees, []);
  const taskPost = (type: string, revision: number) => ({ type, requestId: randomUUID(), id: taskId, revision });
  await reader.request(base + "tasks", taskPost("close", 1), 403);
  const claimed = await bot(base + "agent/tasks", taskPost("claim", 1));
  assert.equal(claimed.task.assignees[0].id, agent.agent.id);
  assert.deepEqual(claimed.entries.at(-1).added, claimed.task.assignees);
  assert.equal(claimed.canRelease, true);
  await bot(base + "agent/tasks", taskPost("close", 2), 403);
  await worker.request(base + "tasks", {
    type: "comment",
    requestId: randomUUID(),
    id: taskId,
    text: "Pouze tuzemsko",
  });
  const proposed = await bot(base + "agent", { ...offer(), task: taskId });
  const task = await call(base + "tasks/" + taskId);
  assert.equal(task.entries.length, 4);
  assert.equal(task.entries.at(-1).work.id, proposed.id);
  assert.equal(task.task.status, "review");
  assert.equal((await call(base + "tasks", taskPost("close", 4), 409)).error, "unfinished-work");
  assert.equal((await call(base + "tasks", taskPost("delete", 4), 409)).error, "unfinished-work");
  assert.equal(proposed.phase, "review");
  assert.equal((await call(base + "evidence")).documents.length, 0);
  await call(base + "work", { type: "discard", id: proposed.id, revision: 1, reason: "Doplňte číslo dokladu" });
  assert.equal((await bot(base + "agent/work/" + proposed.id)).snapshot.reason, "Doplňte číslo dokladu");
  await bot(base + "agent/work/" + draftId, undefined, 404);

  const enable = { type: "mode", id: agent.agent.id, automatic: true };
  assert.equal((await call(base + "agents", enable, 409)).error, "agent-review-required");
  await em.nativeUpdate(AgentRow, { subject: id, id: agent.agent.id }, { automatic: true });
  assert.equal((await call(base + "agents"))[0].automatic, false);
  const standalone = { ...offer(), review: false };
  const waiting = await bot(base + "agent", standalone);
  assert.equal(waiting.phase, "review");
  assert.equal(waiting.snapshot.automatic, false);
  assert.deepEqual(await bot(base + "agent", standalone), waiting);
  assert.equal((await call(base + "evidence")).documents.length, 0);
  const approved = await worker.request(base + "work", { type: "commit", id: waiting.id, revision: 1 });
  assert.equal(approved.work.actor.id, worker.user);
  assert.equal(approved.work.snapshot.author.id, agent.agent.id);
  assert.equal((await bot(base + "agent/inbox")).documents.length, 1);

  const latest = (await bot(base + "agent/tasks/" + taskId)).task;
  const linked = { ...offer(), task: taskId, taskRevision: latest.revision, review: false };
  await bot(base + "agent", { ...linked, taskRevision: latest.revision - 1 }, 409);
  assert.ok((await bot(base + "agent", { ...linked, simulate: true })).simulation);
  await call(base + "work/" + linked.id, undefined, 404);
  const review = await bot(base + "agent", linked);
  assert.equal(review.phase, "review");
  assert.equal(review.snapshot.automatic, false);
  assert.deepEqual(await bot(base + "agent", linked), review);
  assert.equal((await bot(base + "agent/inbox")).documents.length, 1);
  const denied = await call(base + "work", { type: "commit", id: linked.id, revision: 1 }, 409);
  assert.equal(denied.error, "task-completion-required");
  const extra = { type: "start", ...offer(), task: taskId };
  await worker.request(base + "work", extra);
  await worker.request(base + "work", { type: "commit", id: extra.id, revision: 1 }, 409);
  const thread = await call(base + "tasks/" + taskId);
  assert.deepEqual(
    thread.task.changes.map((w: { phase: string }) => w.phase),
    ["draft", "review", "discarded"],
  );
  const attachment = (await call(base + "evidence")).documents[0].id;
  await call(base + "tasks", { type: "open", requestId: randomUUID() }, 422);
  const single = await call(base + "tasks", { type: "open", requestId: randomUUID(), sources: [attachment] });
  assert.equal(single.task.number, 2);
  assert.deepEqual(single.task.sources, [attachment]);
  const attempt = {
    type: "comment",
    id: single.task.id,
    requestId: randomUUID(),
    text: "Prosím doplnit",
    sources: [randomUUID()],
  };
  await call(base + "tasks", attempt, 422);
  assert.equal((await call(base + "tasks/" + single.task.id)).entries.length, 1);
  const yes = { id: linked.id, revision: 1, accept: true };
  const no = { id: extra.id, revision: 1, accept: false };
  const complete = { ...taskPost("close", thread.task.revision), outcome: "done", decisions: [yes, no] };
  for (const decisions of [[yes], [yes, yes], [yes, { ...no, revision: 2 }], [yes, { ...no, id: waiting.id }]]) {
    assert.equal((await call(base + "tasks", { ...complete, decisions }, 409)).error, "unfinished-work");
  }
  await bot(base + "agent/tasks", complete, 403);
  await reader.request(base + "tasks", complete, 403);
  assert.deepEqual(await call(base + "tasks/" + taskId), thread);
  await worker.request(base + "tasks", { type: "attach", id: taskId, requestId: randomUUID(), sources: [attachment] });
  assert.equal((await call(base + "tasks", complete, 409)).error, "stale-task");
  const finish = { ...complete, revision: thread.task.revision + 1 };
  const closed = await call(base + "tasks", finish);
  assert.deepEqual(await call(base + "tasks", finish), closed);
  await call(base + "tasks", { ...finish, decisions: [{ ...yes, accept: false }, no] }, 409);
  assert.equal(closed.task.status, "closed");
  assert.equal(closed.task.outcome, "done");
  assert.equal(closed.task.revision, finish.revision + 3);
  assert.deepEqual(
    closed.entries.slice(-3).map((event: { type: string }) => event.type),
    ["change", "change", "close"],
  );
  assert.deepEqual(closed.entries.at(-3).work, closed.task.changes[0]);
  assert.deepEqual(closed.entries.at(-2).work, closed.task.changes[1]);
  assert.equal(closed.entries.at(-1).outcome, "done");
  const declined = await call(base + "work/" + extra.id);
  assert.equal(declined.work.phase, "discarded");
  assert.equal(declined.work.snapshot.reason, "not-selected-on-task-completion");
  assert.equal(declined.history[1].actor.id, worker.user);
  const accepted = await bot(base + "agent/work/" + linked.id);
  assert.equal(accepted.phase, "committed");
  assert.equal(accepted.revision, 2);
  assert.equal(accepted.actor.id, owner.user);
  assert.equal(accepted.snapshot.author.id, agent.agent.id);
  await bot(base + "agent", { ...offer(), task: taskId }, 409);
  assert.deepEqual(
    (await call(base + "evidence")).documents.map((d: { id: string }) => d.id),
    [attachment, linked.change.operations[0].id],
  );
  const reopened = await call(base + "tasks", taskPost("reopen", closed.task.revision));
  assert.equal(reopened.task.outcome, undefined);
  assert.equal(reopened.entries.at(-2).outcome, "done");
  await reader.request(base + "task-members", undefined, 403);
  await call("companies/" + other + "/task-members", undefined, 403);
  const members = await call(base + "task-members");
  assert.deepEqual(new Set(members.map((m: { id: string }) => m.id)), new Set([owner.user, worker.user, reader.user]));
  assert.deepEqual(await worker.request(base + "task-members"), members);
  const assign = { ...taskPost("assign", reopened.task.revision), user: worker.user };
  await worker.request(base + "tasks", { ...taskPost("assign", reopened.task.revision), agent: agent.agent.id }, 403);
  await reader.request(base + "tasks", assign, 403);
  await call(base + "tasks", assign);
  const assigned = await worker.request(base + "tasks/" + taskId);
  assert.equal(assigned.entries.at(-1).added[0].id, worker.user);
  assert.equal(assigned.canRelease, true);
  assert.equal((await bot(base + "agent/tasks/" + taskId)).canRelease, true);
  const again = await call(base + "tasks", assign);
  assert.equal(again.canRelease, false);
  assert.equal(again.task.revision, assigned.task.revision);
  await call(base + "tasks", { ...assign, user: owner.user }, 409);

  const pending = await bot(base + "agent", { ...offer(), task: taskId });
  const cancel = { ...taskPost("close", assigned.task.revision + 1), outcome: "cancelled" };
  const decision = { id: pending.id, revision: pending.revision, accept: false };
  await call(base + "tasks", { ...cancel, decisions: [{ ...decision, accept: true }] }, 422);
  const cancelled = await call(base + "tasks", { ...cancel, decisions: [decision] });
  assert.equal(cancelled.entries.at(-2).work.phase, "discarded");
  assert.equal((await bot(base + "agent/work/" + pending.id)).phase, "discarded");
  assert.equal((await call(base + "evidence")).documents.length, 2);
  assert.equal(cancelled.task.outcome, "cancelled");
  assert.equal(cancelled.entries.at(-1).outcome, "cancelled");
  assert.equal(cancelled.canDelete, true);
  assert.equal(assigned.canDelete, false);
  assert.equal(claimed.canDelete, false);
  const remove = taskPost("delete", cancelled.task.revision);
  await worker.request(base + "tasks", remove, 403);
  await reader.request(base + "tasks", remove, 403);
  await bot(base + "agent/tasks", remove, 403);
  await call("companies/" + other + "/tasks", remove, 403);
  await call(base + "tasks", taskPost("delete", assigned.task.revision), 409);
  const removed = await call(base + "tasks", remove);
  assert.deepEqual(await call(base + "tasks", remove), removed);
  assert.equal(removed.canDelete, false);
  assert.equal(removed.entries.at(-1).type, "delete");
  assert.equal(removed.entries.at(-1).actor.id, owner.user);
  assert.equal(removed.task.deletedAt, removed.entries.at(-1).time);
  assert.equal(removed.task.outcome, "cancelled");
  assert.deepEqual(removed.entries.slice(0, -1), cancelled.entries);
  const retained = await em.findOneOrFail(TaskRow, { subject: id, id: taskId });
  assert.deepEqual({ ...retained.data, number: retained.taskNumber }, removed.task);
  assert.equal(await em.count(TaskLog, { subject: id, task: taskId }), removed.entries.length);
  await call(base + "tasks/" + taskId, undefined, 404);
  await bot(base + "agent/tasks/" + taskId, undefined, 404);
  await call(base + "tasks", taskPost("reopen", removed.task.revision), 404);
  await call(base + "tasks", taskPost("delete", removed.task.revision), 404);
  await worker.request(base + "tasks", { type: "comment", requestId: randomUUID(), id: taskId, text: "Test" }, 404);

  const own = await worker.request(base + "tasks", { type: "open", requestId: randomUUID(), text: "Omyl" });
  assert.equal(own.canDelete, true);
  const ownRemoval = { ...taskPost("delete", 1), id: own.task.id };
  await worker.request(base + "tasks", ownRemoval);
  await call(base + "tasks/" + own.task.id, undefined, 404);
  const blocked = { ...offer(), task: own.task.id };
  await bot(base + "agent", { ...blocked, simulate: true, taskRevision: 2 }, 409);
  await call(base + "work", { type: "start", ...blocked }, 409);
  await call(base + "work/" + blocked.id, undefined, 404);
  assert.equal((await call(base + "tasks")).count, 1);
  assert.equal((await bot(base + "agent/tasks?closed=true")).count, 0);

  await t.test("multiple assignees share a task and record only the people added or removed", async () => {
    const tasks = base + "tasks";
    const create = {
      type: "open",
      requestId: randomUUID(),
      text: "Společná kontrola",
      users: [worker.user, reader.user],
    };
    const edit = (type: string, revision: number) => ({ ...taskPost(type, revision), id: create.requestId });
    const ids = (actors: { id: string }[]) => actors.map((a) => a.id);
    await call(tasks, { ...create, user: owner.user }, 422);
    await call(tasks, { ...create, users: [worker.user, worker.user] }, 422);
    await call(tasks, { ...create, users: [worker.user, secret()] }, 403);
    await bot(base + "agent/tasks", create, 403);
    const first = await call(tasks, create);
    assert.equal(first.task.status, "open");
    assert.deepEqual(ids(first.task.assignees), create.users);
    assert.deepEqual(first.entries[0].added, first.task.assignees);
    assert.equal(first.canRelease, false);
    assert.equal((await worker.request(tasks + "/" + create.requestId)).canRelease, true);
    assert.equal((await reader.request(tasks + "/" + create.requestId)).canRelease, false);
    await worker.request(tasks, edit("delete", 1), 403);
    await call(tasks, edit("release", 1), 403);

    const joined = await call(tasks, edit("claim", 1));
    assert.deepEqual(ids(joined.task.assignees), [...create.users, owner.user]);
    assert.deepEqual(joined.entries.at(-1).added, [first.task.author]);
    assert.equal(joined.task.status, "working");
    await call(tasks, edit("claim", 2), 409);
    const left = await call(tasks, edit("release", 2));
    assert.deepEqual(left.task.assignees, first.task.assignees);
    assert.deepEqual(left.entries.at(-1).removed, [first.task.author]);
    assert.equal(left.task.status, "working");

    const replace = { ...edit("assign", 3), users: [reader.user, owner.user] };
    await reader.request(tasks, replace, 403);
    await bot(base + "agent/tasks", replace, 403);
    await call(tasks, { ...replace, user: null }, 422);
    await call(tasks, { ...replace, users: [owner.user, owner.user] }, 422);
    await call(tasks, { ...replace, users: [owner.user, secret()] }, 403);
    const changed = await worker.request(tasks, replace);
    assert.deepEqual(await worker.request(tasks, replace), changed);
    assert.equal(changed.task.revision, 4);
    assert.equal(changed.task.status, "working");
    assert.deepEqual(ids(changed.task.assignees), replace.users);
    assert.deepEqual(changed.entries.at(-1).added, [first.task.author]);
    assert.deepEqual(changed.entries.at(-1).removed, [first.task.assignees[0]]);
    assert.equal(changed.canRelease, false);
    await call(tasks, { ...edit("assign", 3), users: [] }, 409);

    const withAgent = await call(tasks, { ...edit("assign", 4), agent: agent.agent.id });
    assert.deepEqual(ids(withAgent.task.assignees), [...replace.users, agent.agent.id]);
    const cleared = await worker.request(tasks, { ...edit("assign", 5), users: [] });
    assert.deepEqual(cleared.entries.at(-1).removed, changed.task.assignees);
    assert.deepEqual(ids(cleared.task.assignees), [agent.agent.id]);
    assert.equal(cleared.task.status, "working");
    await call(tasks, edit("delete", 6));
  });

  await t.test("human assignees and progress are independent across review and close", async () => {
    const outsider = secret();
    em.create(User, { id: outsider, email: outsider + "@example.test", created: Date.now() });
    em.create(Membership, { subject: other, user: outsider, role: "owner" });
    await em.flush();
    const tasks = base + "tasks";
    const create = { type: "open", requestId: randomUUID(), text: "Kontrola", status: "working", user: reader.user };
    const edit = (type: string, revision: number) => ({ ...taskPost(type, revision), id: create.requestId });
    await worker.request(tasks, { ...create, user: outsider }, 403);
    await call(tasks + "/" + create.requestId, undefined, 404);
    await reader.request(tasks, create, 403);
    await bot(base + "agent/tasks", { ...create, status: undefined }, 403);
    await bot(base + "agent/tasks", { ...create, user: undefined }, 403);
    const first = await worker.request(tasks, create);
    assert.deepEqual(await worker.request(tasks, create), first);
    assert.equal(first.task.revision, 1);
    assert.equal(first.entries.length, 1);
    assert.equal(first.task.status, "working");
    assert.equal(first.entries[0].status, "working");
    assert.equal(first.task.assignees[0].id, reader.user);
    assert.deepEqual(first.entries[0].added, first.task.assignees);
    assert.equal((await reader.request(tasks + "/" + create.requestId)).canRelease, false);
    const status = { ...edit("status", 1), status: "open" };
    await reader.request(tasks, status, 403);
    await bot(base + "agent/tasks", status, 403);
    await call(tasks, { ...status, status: "review" }, 422);
    await call(tasks, { ...edit("assign", 1), user: outsider }, 403);
    await call(tasks, { ...edit("assign", 1), user: null, agent: agent.agent.id }, 422);
    const waiting = await worker.request(tasks, status);
    assert.deepEqual(waiting.task.assignees, first.task.assignees);
    assert.equal(waiting.entries.at(-1).status, "open");
    await call(tasks, { ...edit("status", 1), status: "working" }, 409);
    await call(tasks, edit("review", 2));
    await call(tasks, { ...edit("status", 3), status: "working" }, 409);
    const assigned = await worker.request(tasks, { ...edit("assign", 3), user: owner.user });
    assert.equal(assigned.task.status, "review");
    assert.equal(assigned.entries.at(-1).added[0].id, owner.user);
    assert.deepEqual(assigned.entries.at(-1).removed, first.task.assignees);
    assert.equal((await call(tasks, edit("return", 4))).task.status, "open");
    await call(tasks, { ...edit("status", 5), status: "working" });
    const clear = { ...edit("assign", 6), user: null };
    await bot(base + "agent/tasks", clear, 403);
    const unassigned = await worker.request(tasks, clear);
    assert.deepEqual(unassigned.task.assignees, []);
    assert.deepEqual(unassigned.entries.at(-1).removed, assigned.task.assignees);
    assert.deepEqual(unassigned.entries.at(-1).added, []);
    assert.equal(unassigned.task.status, "working");
    await call(tasks, edit("review", 7));
    await call(tasks, edit("close", 8));
    await call(tasks, { ...edit("status", 9), status: "open" }, 409);
    assert.equal((await call(tasks, edit("reopen", 9))).task.status, "working");
  });

  await t.test("task completion previews all selected changes together and rolls back conflicts", async () => {
    const task = single.task.id;
    const editContact = (name: string) => ({
      task,
      id: randomUUID(),
      change: {
        ...change,
        operations: [{ id: randomUUID(), command: { type: "contact", id: key, data: { ...contact, name } } }],
      },
    });
    const first = await bot(base + "agent", editContact("První návrh"));
    const second = (await worker.request(base + "work", { type: "start", ...editContact("Druhý návrh") })).work;
    const capture = await bot(base + "agent", { ...offer(), task });
    const duplicate = editContact("Duplicitní operace");
    duplicate.change.operations[0].id = capture.snapshot.change.operations[0].id;
    await bot(base + "agent", duplicate);
    const empty = { task, type: "start", id: randomUUID(), change: { ...change, operations: [] } };
    await call(base + "work", empty);
    const before = await call(base + "tasks/" + task);
    const evidence = await call(base + "evidence");
    const book = await call(base + "book");
    const finish = (ids: string[]) => ({
      ...taskPost("close", before.task.revision),
      id: task,
      decisions: [first, second, capture, duplicate, empty].map(({ id }) => ({
        id,
        revision: 1,
        accept: ids.includes(id),
      })),
    });
    assert.equal((await call(base + "tasks", finish([empty.id]), 422)).error, "empty-work");
    assert.equal((await call(base + "tasks", finish([duplicate.id, capture.id]), 409)).error, "stale-work");
    // Both contact edits are valid alone, but the second would replace a value the reviewer never saw.
    const conflicting = finish([first.id, second.id, capture.id]);
    assert.equal((await call(base + "tasks", conflicting, 409)).error, "stale-work");
    assert.deepEqual(await call(base + "book"), book);
    assert.deepEqual(await call(base + "evidence"), evidence);
    assert.deepEqual(await call(base + "tasks/" + task), before);
    for (const { id } of conflicting.decisions) {
      const current = await call(base + "work/" + id);
      assert.equal(current.history.length, 1);
      assert.equal(current.work.revision, 1);
      assert.equal(current.changed, false);
    }

    await worker.request(base + "contacts", { id: key, contact: { ...contact, name: "Nový údaj" } });
    assert.equal((await call(base + "tasks", finish([first.id, capture.id]), 409)).error, "stale-work");
    assert.equal((await call(base + "book")).contacts[0].name, "Nový údaj");
    assert.deepEqual(await call(base + "evidence"), evidence);
    assert.deepEqual(await call(base + "tasks/" + task), before);

    const refreshed = await call(base + "work", { type: "refresh", id: first.id, revision: 1 });
    const retry = finish([first.id, capture.id]);
    retry.revision++;
    await call(base + "tasks", retry, 409);
    retry.decisions[0].revision = refreshed.work.revision;
    const complete = await call(base + "tasks", retry);
    assert.equal(complete.task.revision, retry.revision + retry.decisions.length + 1);
    assert.equal((await call(base + "book")).contacts[0].name, "První návrh");
    assert.equal((await call(base + "evidence")).documents.length, evidence.documents.length + 1);
    assert.deepEqual(await call(base + "tasks", retry), complete);
  });

  await call(base + "agents", { type: "revoke", id: agent.agent.id });
  await bot(base + "agent", offer(), 401);
  async function upload(name: string, raw: string) {
    const job = randomUUID(),
      bytes = Buffer.from(raw);
    await call(base + "imports", { type: "start", id: job, name, size: bytes.length });
    for (const offset of [0, 47]) {
      const chunk = {
        type: "chunk",
        id: job,
        offset,
        base64: bytes.subarray(offset, offset === 0 ? 47 : undefined).toString("base64"),
      };
      await call(base + "imports", chunk);
      await call(base + "imports", chunk);
    }
    assert.equal((await call(base + "imports/" + job + "/source")).toString(), raw);
    return job;
  }
  const source =
    Array.from({ length: 28 }, (_, index) => JSON.stringify({ key: String(index), change: offer().change })).join(
      "\n",
    ) + "\nbad json";
  const beforeImport = await call(base + "evidence");
  const job = await upload("batch.jsonl", source);
  const processJob = async (job: string) => {
    for (let i = 0; i < 5; i++) {
      await runImport(db);
      const row = await db.em.fork().findOneOrFail(JobRow, { id: job });
      if (row.phase === "done") return row.progress;
    }
    throw Error("import did not complete");
  };
  const p = await processJob(job);
  assert.equal(p.created, 28);
  assert.equal(p.errors, 1);
  assert.equal((await call(base + "work?job=" + job)).count, 28);
  assert.equal((await processJob(await upload("copy.jsonl", source))).duplicates, 28);
  await db.em
    .fork()
    .nativeUpdate(
      JobRow,
      { id: job },
      { phase: "running", modified: 1, progress: { ...p, processed: 25, created: 25, errors: 0 } },
    );
  assert.equal((await processJob(job)).duplicates, 3);
  assert.deepEqual(await call(base + "evidence"), beforeImport);
  const xml =
    '<inv:invoice xmlns:inv="http://www.stormware.cz/schema/version_2/invoice.xsd" xmlns:typ="http://www.stormware.cz/schema/version_2/type.xsd"><inv:invoiceHeader><inv:id>123</inv:id><inv:invoiceType>issuedInvoice</inv:invoiceType><inv:number><typ:numberRequested>2026042</typ:numberRequested></inv:number></inv:invoiceHeader></inv:invoice>';
  const xmlJob = await upload("faktury.xml", xml);
  assert.equal((await processJob(xmlJob)).created, 1);
  const item = (await call(base + "work?job=" + xmlJob)).rows[0];
  const preview = await call(base + "work/" + item.id);
  assert.equal(preview.preview.effects[0].after.document.data.number, "2026042");
  await call(base + "work", { type: "commit", id: item.id, revision: 1 }, 409);
  await call(base + "work", { type: "refresh", id: item.id, revision: 1 });
  await call(base + "work", { type: "commit", id: item.id, revision: 2 });
  assert.equal((await call(base + "evidence")).documents.at(-1).data.number, "2026042");
  assert.equal((await call(base + "book")).book.invoices.length, 1);
});
