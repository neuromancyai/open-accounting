import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, type TestContext } from "node:test";
import { changeEvidence, FileRow, Membership, Subject, User } from "../src/db.js";
import { library } from "../src/library.js";
import { prepareRecognition, runRecognition } from "../src/recognition.js";
import { createRecognizer } from "../src/recognizer.js";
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
  const work = (model: ReturnType<typeof createRecognizer>) => runRecognition(db, model, subject);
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
  assert.equal(resumed[removed.file].status, "unconfigured");
  assert.deepEqual(resumed[xml], result);
  assert.deepEqual(resumed[legacy], initial[legacy]);
});

integration("a delayed retry resumes extraction after restart and never repeats a successful scan", async (t) => {
  const { db, upload, lookup, work, start } = await setup(t);
  const { file } = await upload();
  const steps: string[] = [];
  const model = createRecognizer(config, async (_, options) => {
    const step = JSON.parse(String(options?.body)).response_format.json_schema.name;
    steps.push(step);
    if (steps.length === 2) return new Response(null, { status: 503 });
    const content = JSON.stringify(step === "classification" ? { kind: "order" } : { kind: "order", number: "1" });
    return Response.json({ choices: [{ message: { content }, finish_reason: "stop" }] });
  });
  assert.equal(await work(model), true);
  const retry = (await lookup())[file];
  assert.deepEqual(retry, { status: "queued", classification: { kind: "order", at: retry.classification?.at } });
  await start();
  assert.equal(await work(model), false);
  await db.em.fork().nativeUpdate(RecognitionRow, { file }, { modified: 0 });
  assert.equal(await work(model), true);
  const success = (await lookup())[file];
  assert.equal(success.status, "recognized");
  assert.deepEqual(success.classification, retry.classification);
  await start();
  assert.equal(await work(model), false);
  assert.deepEqual(steps, ["classification", "extraction", "extraction"]);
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
