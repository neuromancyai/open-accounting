import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  ContractError,
  correctObservation,
  emptyEvidence,
  evidenceTranscriptions,
  observationLineLimit,
  processEvidence,
  type EvidenceAction,
  type EvidenceEntry,
  type RecognitionData,
} from "../src/index.js";

const file = { id: randomUUID(), name: "order.pdf", size: 12, sha256: "1".repeat(64) };
const upload: EvidenceEntry = {
  id: randomUUID(),
  actor: "owner",
  at: 1,
  action: { type: "upload", file },
};
const original: RecognitionData = {
  kind: "order-confirmation",
  number: "SO-15",
  lines: [
    { description: "Pin", quantity: "3" },
    { description: "Pin", quantity: "4" },
    { description: "Bolt", quantity: "15" },
    { description: "Nut", unit: "pcs" },
  ],
};
const ctx = { ico: "11111111", records: [], transcriptions: new Map([[file.id, original]]) };
const uploaded = processEvidence.run(emptyEvidence(), upload, ctx);
const doc = uploaded.documents[0];
const entry = (action: EvidenceAction, at = 2): EvidenceEntry => ({ id: randomUUID(), actor: "editor", at, action });

test("line edits and removals share original positions, even for duplicate descriptions", () => {
  const before = structuredClone(original);
  const pin = { description: "Pin", quantity: "5" };
  const nut = { description: "Nut", unit: "pcs" };
  const bolt = { description: "New bolt", quantity: "1" };
  const action = correctObservation(
    doc,
    { ...doc.data, lines: [pin, nut, { ...bolt, unit: "" }] },
    doc.files,
    [1, 3, null],
  )!;
  assert.deepEqual(action, {
    type: "correct",
    document: doc.id,
    changes: {},
    lineChanges: [{ index: 1, changes: { quantity: "5" } }],
    removedLines: [0, 2],
    addedLines: [bolt],
    files: doc.files,
  });
  const next = processEvidence.run(uploaded, entry(action), ctx);
  assert.deepEqual(next.documents[0].data.lines, [pin, nut, bolt]);
  assert.deepEqual(doc.data, before);
  assert.deepEqual(original, before);
  assert.deepEqual(next.history.reduce((state, e) => processEvidence.run(state, e, ctx), emptyEvidence()), next);
});

test("omitting lines preserves rows, an explicit empty array removes them, and rows may be appended again", () => {
  assert.equal(correctObservation(doc, { kind: doc.data.kind }, doc.files), undefined);
  const remove = correctObservation(doc, { ...doc.data, lines: [] }, doc.files)!;
  assert.deepEqual(remove.removedLines, [0, 1, 2, 3]);
  const empty = processEvidence.run(uploaded, entry(remove), ctx);
  const cleared = empty.documents[0];
  assert.deepEqual(cleared.data.lines, []);
  const lines = [{ description: "Replacement" }];
  const append = correctObservation(cleared, { ...cleared.data, lines }, doc.files)!;
  assert.deepEqual(append.addedLines, lines);
  const updated = processEvidence.run(empty, entry(append, 3), ctx);
  assert.deepEqual(updated.documents[0].data.lines, lines);
  assert.equal(correctObservation(updated.documents[0], updated.documents[0].data, doc.files, [0]), undefined);
});

test("corrections reject ambiguous row maps, duplicate indices and edits to deleted rows", () => {
  const values = { ...doc.data, lines: doc.data.lines!.slice(0, 2) };
  for (const map of [[0], [1, 0], [0, 0], [0, 5], [null, 1]]) {
    assert.throws(() => correctObservation(doc, values, doc.files, map), { code: "document-link", field: "lines" });
  }
  const change = { index: 1, changes: { quantity: "1" } };
  for (const options of [
    { removedLines: [1, 1] },
    { removedLines: [4] },
    { lineChanges: [change, change] },
    { lineChanges: [change], removedLines: [1] },
  ]) {
    const action = entry({ type: "correct", document: doc.id, changes: {}, files: doc.files, ...options });
    assert.throws(() => processEvidence.run(uploaded, action, ctx), { code: "document-link" });
  }
  const invalid = entry({
    type: "correct",
    document: doc.id,
    changes: {},
    files: doc.files,
    addedLines: [{ description: "  " }],
  });
  assert.throws(
    () => processEvidence.run(uploaded, invalid, ctx),
    (e) => e instanceof ContractError && e.issues.some((issue) => issue.pointer === "/action/addedLines/0/description"),
  );
});

test("the line limit applies after removal and addition together", () => {
  const lines = Array.from({ length: observationLineLimit }, (_, i) => ({ description: "Item " + i }));
  const full = correctObservation(doc, { ...doc.data, lines }, doc.files, lines.map(() => null))!;
  const next = processEvidence.run(uploaded, entry(full), ctx);
  assert.deepEqual(next.documents[0].data.lines, lines);
  const overflow = { ...full, removedLines: [0] };
  assert.throws(() => processEvidence.run(uploaded, entry(overflow), ctx), {
    code: "document-over-limit",
    field: "addedLines",
  });
});

test("a successful retry cannot shift manual lines or redirect later cell edits", () => {
  const base = { type: "correct", document: doc.id, changes: {}, files: doc.files } as const;
  const entries = [
    upload,
    entry({ ...base, addedLines: [{ description: "Manual" }] }),
    entry({ ...base, lineChanges: [{ index: 0, changes: { quantity: "12" } }] }, 3),
  ];
  const transcriptions = evidenceTranscriptions(entries, new Map([[file.id, { at: 4, data: original }]]));
  const state = entries.reduce((s, e) => processEvidence.run(s, e, { ...ctx, transcriptions }), emptyEvidence());
  assert.deepEqual(state.documents[0].data, {
    kind: original.kind,
    number: original.number,
    lines: [{ description: "Manual", quantity: "12" }],
  });
  assert.equal(original.lines!.length, 4);
});
