import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, type TestContext } from "node:test";
import { compareRecognition, createRecognizer, type Recognizer } from "@open-accounting/intelligence";
import type { EvidenceAction } from "@open-accounting/ontology";
import { changeEvidence, evidence, FileRow, Membership, Subject, User } from "../src/db.js";
import { library } from "../src/library.js";
import { prepareRecognition, runRecognition } from "../src/recognition.js";
import { RecognitionRow } from "../src/workTables.js";
import { testDatabase } from "./fixture.js";

const integration = process.env.TEST_DATABASE_URL ? test : test.skip;
const config = { OPENAI_API_KEY: "test-key" };

async function setup(t: TestContext) {
  const db = await testDatabase();
  t.after(() => db.close());
  const em = db.em.fork();
  const subject = randomUUID();
  const identity = { name: "One", ico: "11111111", dic: "CZ11111111", registry: "KS Brno, C 1", seat: "Brno" };
  em.create(Subject, { id: subject, identity, year: "2026" });
  const account = em.create(User, { id: randomUUID(), email: subject + "@example.test", created: Date.now() });
  em.create(Membership, { subject, user: account.id, role: "owner" });
  await em.flush();

  const upload = async () => {
    const requestId = randomUUID();
    const upload = { name: "order.pdf", base64: Buffer.from("%PDF-1.7\n%%EOF").toString("base64") };
    const state = await changeEvidence(db.em.fork(), account, subject, { requestId, upload }, true);
    return { file: state.artifacts.at(-1)!.id, document: requestId, revision: state.history.length };
  };
  const lookup = async () => (await library(db.em.fork(), account, subject)).recognition;
  const start = (configured = true) => prepareRecognition(db.em.fork(), configured, subject);
  const work = (model: Recognizer) => runRecognition(db, model, subject);
  return { db, subject, account, upload, lookup, start, work };
}

integration("startup only processes legacy XML locally and resumes active, previously enrolled uploads", async (t) => {
  const { db, subject, account, upload, lookup, start, work } = await setup(t);
  const em = db.em.fork();
  const old = (name: string, source: string | null, contents: Buffer) => {
    const id = randomUUID();
    em.create(FileRow, { subject, id, name, source, contents, size: contents.length });
    return id;
  };
  const legacy = old("private.pdf", "intake", Buffer.from("%PDF-1.7\n%%EOF"));
  const template = old("template.zip", null, Buffer.from("zip"));
  const xml = old(
    "old.ISDOC",
    "intake",
    Buffer.from('<Invoice xmlns="http://isdoc.cz/namespace/2013"><DocumentType>1</DocumentType><ID>123</ID></Invoice>'),
  );
  await em.flush();
  await start();
  await start();
  const initial = await lookup();
  assert.equal(initial[legacy].status, "legacy");
  assert.equal(initial[template], undefined);
  assert.equal(initial[xml].status, "queued");
  let requests = 0;
  const local = createRecognizer(config, async () => {
    requests++;
    throw new Error("unexpected network request");
  });
  assert.equal(await work(local), true);
  assert.equal(await work(local), false);
  assert.equal(requests, 0);
  const result = (await lookup())[xml];
  assert.ok(result.status === "recognized" && result.method === "isdoc" && result.data.number === "123");

  const current = await upload();
  const removed = await upload();
  await work(createRecognizer({}));
  await work(createRecognizer({}));
  await changeEvidence(db.em.fork(), account, subject, {
    requestId: randomUUID(),
    revision: removed.revision,
    action: { type: "review", document: removed.document, status: "archived" },
  });
  await start(false);
  assert.equal((await lookup())[current.file].status, "unconfigured");
  await start();
  const resumed = await lookup();
  assert.equal(resumed[current.file].status, "queued");
  assert.equal(resumed[removed.file], undefined);
  assert.deepEqual(resumed[xml], result);
  assert.deepEqual(resumed[legacy], initial[legacy]);
});

integration("single-pass AI results survive startup and still populate the original document", async (t) => {
  const { db, subject, account, upload, lookup, work, start } = await setup(t);
  const { file } = await upload();
  const prior = {
    status: "recognized",
    method: "ai",
    data: { kind: "order", number: "01" },
    at: Date.now(),
  } as const;
  await db.em.fork().nativeUpdate(RecognitionRow, { file }, { status: "recognized", result: prior });
  await start();
  assert.equal(await work(createRecognizer({})), false);
  assert.deepEqual((await lookup())[file], prior);
  assert.deepEqual((await evidence(db.em.fork(), account, subject)).documents[0].data, prior.data);
});

integration("a partial comparison keeps both reads and never presents the first kind as confirmed", async (t) => {
  const { upload, lookup, work, start } = await setup(t);
  const { file } = await upload();
  const first = { kind: "invoice", number: "01", amount: "12.00" };
  const second = { kind: "receipt", number: "01" };
  const replies = [{ kind: first.kind }, first, { kind: second.kind }, second];
  const model = createRecognizer(config, async () =>
    Response.json({ choices: [{ message: { content: JSON.stringify(replies.shift()) } }] }),
  );
  assert.equal(await work(model), true);
  const result = (await lookup())[file];
  assert.equal(result.status, "recognized");
  assert.equal(result.method, "ai");
  assert.ok(!("data" in result));
  assert.ok(!("classification" in result));
  assert.deepEqual(result.comparison, {
    type: "partial",
    passes: [first, second],
    consensus: { number: "01" },
    differences: [
      { id: "/kind", path: "/kind", type: "mismatch", values: ["invoice", "receipt"] },
      { id: "/amount", path: "/amount", type: "missing", values: ["12.00", null] },
    ],
  });
  await start();
  assert.equal(await work(model), false);
  assert.deepEqual((await lookup())[file], result);
});

integration("a country-prefixed company ID cannot prefill a disputed VAT ID", async (t) => {
  const { db, subject, account, upload, work } = await setup(t);
  await upload();
  await work(async () => compareRecognition(
    { kind: "invoice", seller: "CZ12345678", sellerVatId: "CZ12345678" },
    { kind: "invoice", seller: "CZ12345678", sellerVatId: "CZ12345679" },
  ));
  const { documents: [doc] } = await evidence(db.em.fork(), account, subject);
  assert.deepEqual(doc.unresolved, ["/sellerVatId"]);
  assert.deepEqual(doc.data, { kind: "invoice" });
});

integration("manual resolutions replay independently of both original AI reads", async (t) => {
  const { db, subject, account, upload, lookup, work } = await setup(t);
  const read = () => evidence(db.em.fork(), account, subject);
  const save = (revision: number, action: EvidenceAction) =>
    changeEvidence(db.em.fork(), account, subject, { requestId: randomUUID(), revision, action });

  const header = await upload();
  await work(async () =>
    compareRecognition(
      { kind: "invoice", number: "01", amount: "12" },
      { kind: "invoice", number: "01", amount: "13" },
    ),
  );
  const items = await upload();
  await work(async () =>
    compareRecognition(
      { kind: "invoice", lines: [{ description: "A" }, { description: "B", quantity: "1" }] },
      { kind: "order", lines: [{ description: "X" }, { description: "B", quantity: "2" }] },
    ),
  );
  const original = await lookup();
  const before = await read();
  const [first, second] = before.documents;
  assert.deepEqual(first.unresolved, ["/amount"]);
  assert.deepEqual(second.unresolved, ["/kind", "/lines/0/description", "/lines/1/quantity"]);
  assert.deepEqual(second.data, { kind: "unknown", lines: [{ description: "" }, { description: "B" }] });

  const edit = { type: "correct" as const, document: items.document, files: [items.file] };
  await assert.rejects(save(items.revision, { ...edit, changes: { note: "Unrelated" } }), {
    code: "recognition-unresolved",
  });
  await assert.rejects(save(items.revision, { ...edit, changes: { kind: "unknown" }, removedLines: [0] }), {
    code: "recognition-unresolved",
  });
  assert.deepEqual(await read(), before);

  const cleared = await save(items.revision, {
    type: "correct",
    document: header.document,
    files: [header.file],
    changes: { amount: "" },
  });
  const resolved = await save(cleared.history.length, {
    ...edit,
    changes: { kind: "unknown" },
    removedLines: [0],
    lineChanges: [{ index: 1, changes: { quantity: "3" } }],
    addedLines: [{ description: "C" }],
  });
  await save(resolved.history.length, { ...edit, changes: { note: "Reviewed" } });
  const { documents } = await read();
  assert.ok(documents.every((doc) => !("unresolved" in doc)));
  assert.deepEqual(documents[0].data, { kind: "invoice", number: "01", amount: "" });
  assert.deepEqual(documents[1].data, {
    kind: "unknown",
    lines: [{ description: "B", quantity: "3" }, { description: "C" }],
    note: "Reviewed",
  });
  assert.deepEqual(await lookup(), original);
});

integration("retries restart both passes and only publish the completed comparison", async (t) => {
  const { db, upload, lookup, work, start } = await setup(t);
  const { file } = await upload();
  const steps: string[] = [];
  let duringSecondPass: unknown;
  const model = createRecognizer(config, async (_, options) => {
    const step = JSON.parse(String(options?.body)).response_format.json_schema.name;
    steps.push(step);
    if (steps.length === 4) {
      duringSecondPass = (await lookup())[file];
      return new Response(null, { status: 503 });
    }
    const content = JSON.stringify(step === "classification" ? { kind: "order" } : { kind: "order", number: "1" });
    return Response.json({ choices: [{ message: { content }, finish_reason: "stop" }] });
  });
  assert.equal(await work(model), true);
  assert.deepEqual(duringSecondPass, { status: "processing" });
  assert.deepEqual((await lookup())[file], { status: "queued" });
  await start();
  assert.equal(await work(model), false);
  await db.em.fork().nativeUpdate(RecognitionRow, { file }, { modified: 0 });
  assert.equal(await work(model), true);
  const success = (await lookup())[file];
  assert.equal(success.status, "recognized");
  assert.equal(success.comparison?.type, "successful");
  assert.deepEqual(success.comparison.consensus, { kind: "order", number: "1" });
  assert.ok(!("data" in success));
  assert.ok(!("classification" in success));
  await start();
  assert.equal(await work(model), false);
  assert.deepEqual(steps, [
    "classification", "extraction", "classification", "extraction",
    "classification", "extraction", "classification", "extraction",
  ]);
});

integration("provider outages exhaust a fixed retry budget, even across restarts", async (t) => {
  const { db, upload, lookup, work, start } = await setup(t);
  const { file } = await upload();
  let calls = 0;
  const unavailable = createRecognizer(config, async () => {
    calls++;
    return new Response(null, { status: 429 });
  });
  for (const status of ["queued", "queued", "failed"]) {
    await db.em.fork().nativeUpdate(RecognitionRow, { file }, { modified: 0 });
    assert.equal(await work(unavailable), true);
    assert.deepEqual((await lookup())[file], { status });
    await start();
  }
  assert.equal(await work(unavailable), false);
  assert.equal(calls, 3);

  const interrupted = await upload();
  await db.em.fork().nativeUpdate(
    RecognitionRow,
    { file: interrupted.file },
    {
      status: "processing",
      result: { status: "processing", attempts: 3 },
      lease: randomUUID(),
      modified: 0,
    },
  );
  assert.equal(await work(unavailable), true);
  assert.equal((await lookup())[interrupted.file].status, "failed");
  assert.equal(calls, 3);
});
