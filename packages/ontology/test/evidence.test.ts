import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  tradeHistory,
  emptyEvidence,
  evidenceUsage,
  evidenceTranscriptions,
  canLink,
  correctObservation,
  processEvidence,
  primaryEvidenceTarget,
  DocumentKind,
  commercialRole,
  documentPerspective,
  EvidenceAction,
  remainingQuantity,
  registerEvent,
  type EvidenceEntry,
  type BusinessEvent,
  type BusinessLine,
  type EvidenceState,
  type DocumentRow,
} from "../src/index.js";
const seller = "11111111",
  buyer = "22222222",
  external = "33333333";
const line: BusinessLine = { description: "Papír", kind: "goods", unitNet: "15.30", quantity: 10 };
const order: BusinessEvent = { kind: "order", date: "2026-03-01", buyer, seller, number: "O1", lines: [line] };

test("the primary target of a typed observation distinguishes trade events from accounting records", () => {
  assert.equal(primaryEvidenceTarget("unknown"), undefined);
  for (const kind of ["order", "order-confirmation"] as const)
    assert.deepEqual(primaryEvidenceTarget(kind), { type: "activity", kind: "order" });
  assert.deepEqual(primaryEvidenceTarget("delivery-note"), { type: "activity", kind: "delivery" });
  for (const kind of DocumentKind.options)
    assert.deepEqual(primaryEvidenceTarget(kind), { type: "record", kind });
});

test("recognition supplies defaults and corrections retain the original and unchanged lines on replay", () => {
  const file = { id: randomUUID(), name: "order.pdf", size: 12, sha256: "1".repeat(64) };
  const original = {
    kind: "order-confirmation" as const,
    number: "SO-15",
    amount: "12.34",
    currency: "EUR",
    bankAccount: "DE89370400440532013000",
    seller: "DE123456789",
    lines: [
      { description: "Pin", quantity: "3" },
      { description: "Bolt", quantity: "2" },
    ],
  };
  const ctx = { ico: seller, records: [], transcriptions: new Map([[file.id, original]]) };
  const uploaded = processEvidence.run(
    emptyEvidence(),
    {
      id: randomUUID(),
      actor: "owner",
      at: 1,
      action: { type: "upload", file },
    },
    ctx,
  );
  const doc = uploaded.documents[0];
  assert.equal(doc.data.sellerVatId, original.seller);
  assert.equal(correctObservation(doc, { ...doc.data, buyer: "" }, doc.files), undefined);
  const values = structuredClone(doc.data);
  values.bankAccount = "000019-2000145399/0800";
  values.kind = "unknown";
  values.amount = "";
  values.lines![1].quantity = "4";
  const correction = correctObservation(doc, values, doc.files)!;
  assert.deepEqual(correction.changes, { kind: "unknown", amount: "", bankAccount: "000019-2000145399/0800" });
  assert.deepEqual(correction.lineChanges, [{ index: 1, changes: { quantity: "4" } }]);
  const entry = { id: randomUUID(), actor: "reviewer", at: 2, action: correction };
  assert.throws(() => processEvidence.run({ ...uploaded, pendingFiles: [file.id] }, entry, ctx), /recognition-pending/);
  const corrected = processEvidence.run(uploaded, entry, ctx);
  assert.deepEqual(corrected.documents[0].data, values);
  assert.equal(original.lines[1].quantity, "2");
  assert.equal(original.bankAccount, "DE89370400440532013000");
  assert.equal(doc.data.amount, "12.34");
  assert.deepEqual(
    corrected.history.reduce((s, e) => processEvidence.run(s, e, ctx), emptyEvidence()),
    corrected,
  );
});

test("a late scan enriches evidence without breaking a link made after an unsuccessful attempt", () => {
  const file = { id: randomUUID(), name: "order.pdf", size: 12, sha256: "1".repeat(64) };
  const document = randomUUID();
  const entries: EvidenceEntry[] = [
    { id: document, actor: "owner", at: 1, action: { type: "upload", file } },
    {
      id: randomUUID(),
      actor: "owner",
      at: 2,
      action: {
        type: "correct",
        document,
        changes: { kind: "order-confirmation", number: "SO-15" },
        files: [file.id],
      },
    },
    { id: randomUUID(), actor: "owner", at: 3, action: { type: "register", document, event: order } },
  ];
  const result = { at: 4, data: { kind: "order" as const, number: "wrong", buyer: external, amount: "12.34" } };
  const transcriptions = evidenceTranscriptions(entries, new Map([[file.id, result]]));
  const ctx = { ico: seller, records: [], transcriptions };
  const state = entries.reduce((s, entry) => processEvidence.run(s, entry, ctx), emptyEvidence());
  assert.deepEqual(state.documents[0].data, { kind: "order-confirmation", number: "SO-15", amount: "12.34" });
  assert.equal(state.documents[0].links[0].id, entries[2].id);
  assert.equal(result.data.buyer, external);
});
function scenario() {
  let state = emptyEvidence();
  return {
    get state() {
      return state;
    },
    run(action: EvidenceEntry["action"], actor = "operator") {
      const id = randomUUID();
      state = processEvidence.run(state, { id, actor, at: 1, action }, { ico: seller, records: [] });
      return id;
    },
  };
}
test("a document's direction follows correspondence and never grants a commercial role", () => {
  assert.equal(documentPerspective(order, seller), "received");
  assert.equal(documentPerspective(order, buyer), "issued");
  assert.equal(documentPerspective({ ...order, kind: "order-confirmation" }, buyer), "received");
  assert.equal(
    documentPerspective({ ...order, kind: "invoice", issuer: buyer, recipient: seller }, seller),
    "received",
  );
  assert.equal(commercialRole(order, seller), "seller");
  assert.equal(commercialRole(order, external), "external");
  assert.equal(documentPerspective({ kind: "unknown" }, seller), "unknown");
  assert.equal(documentPerspective(order, external), "external");
});
test("incomplete raw files and unrelated descriptions can be kept and archived forever", () => {
  const s = scenario();
  const f = randomUUID();
  const id = s.run({ type: "upload", file: { id: f, name: "a.pdf", size: 9, sha256: "a".repeat(64) } });
  const d = s.run({
    type: "capture",
    files: [f],
    data: { kind: "invoice", date: "??", seller: "invalid", amount: "?" },
  });
  s.run({ type: "capture", files: [], data: { kind: "unknown" } });
  const before = s.state;
  s.run({ type: "review", document: id, status: "archived" });
  assert.equal(before.documents[0].status, "pending");
  assert.equal(s.state.documents[0].status, "archived");
  assert.equal(s.state.documents[1].data.date, "??");
  assert.equal(s.state.activities.length, 0);
  assert.throws(() => s.run({ type: "revise", document: id, files: [], data: { kind: "other" } }), /document-link/);
  assert.throws(
    () => s.run({ type: "revise", document: d, files: [randomUUID()], data: { kind: "other" } }),
    /document-link/,
  );
  assert.equal(s.state.artifacts.length, 0);
  assert.deepEqual(s.state.documents[1].files, []);
});
test("received PDFs retain their original file and record while observations stay editable", () => {
  const record: DocumentRow = {
    id: "purchase/1",
    direction: "received",
    kind: "invoice",
    number: "PF-1",
    document: "FV-123",
    date: order.date,
    description: "Papír",
    party: { ico: seller, name: "Dodavatel", seat: "Brno", dic: "" },
    amount: "15.30",
  };
  const file = { id: randomUUID(), name: "faktura.pdf", size: 12, sha256: "a".repeat(64) };
  const upload = { type: "upload", file, record: record.id } as const;
  const entry = { id: file.id, actor: "operator", at: 1, action: upload };
  const ctx = { ico: buyer, records: [record] };
  assert.equal(EvidenceAction.safeParse(upload).success, false);
  assert.throws(() => processEvidence.run(emptyEvidence(), entry, { ...ctx, records: [] }), /document-link/);
  assert.throws(
    () => processEvidence.run(emptyEvidence(), entry, { ...ctx, records: [{ ...record, direction: "issued" }] }),
    /document-link/,
  );
  const state = processEvidence.run(emptyEvidence(), entry, ctx);
  const target = { type: "record", id: record.id } as const;
  const doc = state.documents[0];
  assert.deepEqual(doc.data, { kind: "invoice", number: record.document });
  assert.equal(doc.attachedTo, record.id);
  assert.deepEqual(evidenceUsage(state, { tasks: {}, imports: {} }).get(doc.id)?.links, [target]);
  assert.deepEqual(doc.files, [file.id]);
  assert.equal(doc.attachedFile, file.id);
  assert.equal(doc.status, "pending");
  assert.deepEqual(state.artifacts, [file]);
  const apply = (action: EvidenceEntry["action"]) =>
    processEvidence.run(state, { id: randomUUID(), actor: "operator", at: 2, action }, ctx);
  assert.throws(() => apply({ type: "unlink", document: doc.id, target }), /document-link/);
  const edit = { type: "revise", document: doc.id, data: { ...doc.data, note: "K ověření" } } as const;
  assert.throws(() => apply({ ...edit, files: [] }), /document-link/);
  const relabelled = apply({ ...edit, files: doc.files, data: { kind: "receipt" } });
  assert.equal(relabelled.documents[0].data.kind, "receipt");
  assert.equal(relabelled.documents[0].attachedTo, record.id);
  const revised = apply({ ...edit, files: doc.files });
  assert.equal(revised.documents[0].data.note, "K ověření");
  assert.equal(revised.documents[0].attachedTo, record.id);
  assert.deepEqual(
    revised.history.reduce((acc, event) => processEvidence.run(acc, event, ctx), emptyEvidence()),
    revised,
  );
});

test("sorting is derived from actual uses, independent of labels, reviews and proposed links", () => {
  const s = scenario();
  const files = [randomUUID(), randomUUID()];
  const [a, b] = files.map((id) =>
    s.run({ type: "upload", file: { id, name: "scan.pdf", size: 12, sha256: "a".repeat(64) } }),
  );
  const grouped = s.run({ type: "capture", files, data: { kind: "order" } });
  const declared = s.run({ type: "capture", files: [files[0]], data: { kind: "order" } });
  const target = { type: "activity" as const, id: s.run({ type: "register", event: order }) };
  const refs = { tasks: {}, imports: {} };
  const usage = () => evidenceUsage(s.state, refs);
  const proposal = s.run({ type: "propose", document: declared, target, reason: "Shoda" });
  s.run({ type: "review", document: a, status: "reviewed" });
  assert.equal(usage().get(a)?.sorted, false);
  s.run({ type: "decide", proposal, accept: true });
  assert.deepEqual(usage().get(a)?.links, [target]);
  assert.equal(usage().get(grouped)?.sorted, true);
  assert.equal(usage().get(b)?.sorted, false);
  s.run({ type: "unlink", document: declared, target });
  assert.equal(usage().get(a)?.sorted, false);
  const task = { id: randomUUID(), number: 12 };
  const assigned = evidenceUsage(s.state, { tasks: { [grouped]: [task], [a]: [task] }, imports: {} });
  assert.deepEqual(assigned.get(a)?.tasks, [task]);
  assert.deepEqual(assigned.get(b)?.tasks, [task]);
  const used = evidenceUsage(s.state, {
    tasks: {},
    imports: { [files[0]]: ["Export XML"] },
    changes: { [b]: [{ id: randomUUID(), title: "Přijetí" }] },
  });
  assert.deepEqual(used.get(a)?.imports, ["Export XML"]);
  assert.equal(used.get(b)?.sorted, true);
  assert.equal(used.get(b)?.changes[0].title, "Přijetí");
});
test("independent proposals require a live compatible target, revisions invalidate decisions", () => {
  const s = scenario();
  const id = s.run({ type: "register", event: order });
  const target = { type: "activity" as const, id };
  const document = s.run({ type: "capture", files: [], data: { kind: "order" } });
  const propose = () => s.run({ type: "propose", document, target, reason: "Reference" });
  const first = propose();
  assert.deepEqual(s.state.documents[0].links, []);
  s.run({ type: "decide", proposal: first, accept: false }, "accountant");
  const second = propose();
  s.run({ type: "revise", document, files: [], data: { kind: "order-confirmation" } });
  assert.throws(() => s.run({ type: "decide", proposal: second, accept: true }), /document-link/);
  const third = propose();
  s.run({ type: "decide", proposal: third, accept: true }, "accountant");
  assert.deepEqual(s.state.documents[0].links, [target]);
  assert.deepEqual(
    s.state.proposals.map((p) => p.status),
    ["rejected", "superseded", "accepted"],
  );
  assert.throws(() => s.run({ type: "revise", document, data: { kind: "delivery-note" }, files: [] }), /document-link/);
  s.run({ type: "unlink", document, target });
  assert.deepEqual(s.state.documents[0].links, []);
});
test("open recognition differences block review and new links while leaving safe actions available", () => {
  const s = scenario();
  const document = s.run({ type: "capture", files: [], data: { kind: "order" } });
  const linked = s.run({ type: "register", document, event: order });
  const target = { type: "activity" as const, id: s.run({ type: "register", event: { ...order, number: "O2" } }) };
  const proposal = s.run({ type: "propose", document, target, reason: "Reference" });
  s.state.documents[0].unresolved = ["/number"];
  const error = { code: "recognition-unresolved" };
  assert.equal(canLink(s.state.documents[0], target, s.state, { ico: seller, records: [] }), false);
  assert.throws(() => s.run({ type: "review", document, status: "reviewed" }), error);
  assert.throws(() => s.run({ type: "link", document, target }), error);
  assert.throws(() => s.run({ type: "decide", proposal, accept: true }), error);
  assert.throws(() => s.run({ type: "register", document, event: { ...order, number: "O3" } }), error);
  s.run({ type: "decide", proposal, accept: false });
  s.run({ type: "unlink", document, target: { type: "activity", id: linked } });
  assert.deepEqual(s.state.documents[0].unresolved, ["/number"]);
  s.run({ type: "correct", document, changes: { number: "O2" }, files: [] });
  s.run({ type: "link", document, target });
  assert.deepEqual(s.state.documents[0].links, [target]);
  s.run({ type: "review", document, status: "archived" });
  assert.deepEqual(s.state.documents[0].links, []);
});
test("one order supports partial deliveries and direct supply without double allocation", () => {
  const s = scenario();
  const id = s.run({ type: "register", event: order });
  const generated = {
    type: "generate",
    format: "order-confirmation",
    number: "C1",
    date: order.date,
    activity: id,
  } as const;
  s.run(generated);
  assert.throws(() => s.run(generated), /duplicate-document/);
  assert.throws(() => s.run({ ...generated, format: "delivery-note" }), /document-link/);
  const part = (source: string, quantity: number) => ({ ...line, from: { id: source, line: 0 }, quantity });
  const next = (number: string, kind: "delivery" | "supply", lines: BusinessLine[]) =>
    s.run({ type: "register", event: { ...order, kind, number, lines } });
  const first = next("D1", "delivery", [part(id, 5)]);
  const second = next("D2", "delivery", [part(id, 3)]);
  assert.equal(remainingQuantity(s.state.activities, id, 0), 2);
  assert.throws(() => next("D3", "delivery", [part(id, 2), part(id, 1)]), /document-over-limit/);
  assert.throws(() => next("D3", "delivery", [part(first, 2)]), /document-link/);
  assert.throws(() => next("P1", "supply", [{ ...part(first, 1), description: "Other" }]), /document-link/);
  assert.throws(
    () => registerEvent.run(s.state.activities, { ...order, buyer: external, kind: "delivery", lines: [part(id, 1)] }),
    /document-link/,
  );
  next("P1", "supply", [part(first, 3), part(second, 3)]);
  next("P2", "supply", [part(first, 2), part(id, 2)]);
  assert.throws(() => next("P3", "supply", [part(first, 1)]), /document-over-limit/);
  assert.equal(remainingQuantity(s.state.activities, id, 0), 0);
  assert.equal(remainingQuantity(s.state.activities, first, 0), 0);
  const snapshot: EvidenceState = s.state;
  assert.deepEqual(
    snapshot.history.reduce(
      (state, entry) => processEvidence.run(state, entry, { ico: external, records: [] }),
      emptyEvidence(),
    ),
    snapshot,
  );
});

test("creating an order while reviewing a scan connects both in one operation", () => {
  const s = scenario();
  const document = s.run({ type: "capture", data: { kind: "order", date: "illegible" }, files: [] });
  assert.throws(() => s.run({ type: "register", event: { ...order, kind: "delivery" }, document }), /document-link/);
  const id = s.run({ type: "register", event: order, document });
  assert.deepEqual(s.state.documents[0].links, [{ type: "activity", id }]);
  const other = s.run({ type: "register", event: { ...order, number: "O2" } });
  const delivery = s.run({
    type: "register",
    event: {
      ...order,
      kind: "delivery",
      lines: [id, other].map((source) => ({ ...line, from: { id: source, line: 0 } })),
    },
  });
  const supply = s.run({
    type: "register",
    event: { ...order, kind: "supply", lines: [{ ...line, from: { id: delivery, line: 0 } }] },
  });
  const all = s.state.activities;
  assert.deepEqual(
    tradeHistory(all, all[0]).children.map((a) => a.id),
    [delivery, supply],
  );
  assert.deepEqual(
    tradeHistory(all, all[1]).children.map((a) => a.id),
    [delivery],
  );
  assert.deepEqual(
    tradeHistory(all, all[3]).parents.map((a) => a.id),
    [id, delivery],
  );
});
