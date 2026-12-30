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
  unresolvedAfterCorrection,
  type EvidenceAction,
  type EvidenceEntry,
  type Observation,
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

test("review keeps original cell paths across repeated descriptions, deletions and a new row", () => {
  const unresolved = [
    "/amount", "/buyer", "/lines/0/rate", "/lines/1/unitNet", "/lines/2/unitNet", "/lines/3/quantity",
  ];
  const source = { ...doc, unresolved };
  const lines = [original.lines![1], { ...original.lines![3], quantity: "5" }, { description: "Pin", quantity: "1" }];
  const blanks = new Set(["/amount", "/seller", "/lines/1/unitNet", "/lines/3/quantity"]);
  const action = correctObservation(source, { ...doc.data, buyer: "123", lines }, doc.files, [1, 3, null], blanks)!;
  assert.deepEqual(action.changes, { buyer: "123", amount: "" });
  assert.deepEqual(action.lineChanges, [
    { index: 1, changes: { unitNet: "" } },
    { index: 3, changes: { quantity: "5" } },
  ]);
  assert.deepEqual(action.removedLines, [0, 2]);
  assert.deepEqual(action.addedLines, [lines[2]]);
  assert.deepEqual(unresolvedAfterCorrection(unresolved, action), []);
  const result = processEvidence.run({ ...uploaded, documents: [source] }, entry(action), ctx);
  assert.equal(result.documents[0].unresolved, undefined);
  assert.deepEqual(result.documents[0].data.lines, [{ ...lines[0], unitNet: "" }, lines[1], lines[2]]);
  assert.deepEqual(result.history.reduce((s, e) => processEvidence.run(s, e, ctx), emptyEvidence()), result);
  assert.deepEqual(source.data, original);
});

function partial(data: Observation, unresolved: string[]) {
  const context = { ...ctx, transcriptions: evidenceTranscriptions([upload], new Map([[file.id, { at: 1, data }]])) };
  const state = processEvidence.run(emptyEvidence(), upload, context);
  const source = state.documents[0];
  source.unresolved = unresolved;
  return {
    source,
    apply: (action: EvidenceAction) => processEvidence.run(state, entry(action), context).documents[0],
  };
}

test("unanswered fields, whitespace and whole-document replacements cannot stand in for decisions", () => {
  const unresolved = ["/kind", "/number", "/lines/0/description", "/lines/0/quantity"];
  const { source, apply } = partial({ kind: "unknown", lines: [{ description: "" }] }, unresolved);
  const values: Observation = { kind: "unknown", lines: [{ description: "Pin" }] };
  const action = correctObservation(source, values, source.files, [0], new Set(unresolved))!;
  assert.deepEqual(action.changes, { kind: "unknown", number: "" });
  assert.deepEqual(action.lineChanges, [{ index: 0, changes: { description: "Pin", quantity: "" } }]);
  const error = { code: "recognition-unresolved" };
  assert.throws(() => apply({ type: "revise", document: source.id, data: values, files: source.files }), error);
  assert.throws(() => apply({ ...action, changes: { number: "" } }), error);
  for (const number of [undefined, "  "]) {
    assert.throws(() => apply({ ...action, changes: { kind: "unknown", number } }), error);
  }
  assert.throws(() => apply({ ...action, lineChanges: [{ index: 0, changes: { quantity: "" } }] }), error);
  const whitespace = { description: "Pin", quantity: " " };
  assert.throws(() => apply({ ...action, lineChanges: [{ index: 0, changes: whitespace }] }), error);
  assert.deepEqual(apply(action).data, { kind: "unknown", number: "", lines: [{ description: "Pin", quantity: "" }] });
  assert.equal(correctObservation(doc, doc.data, doc.files, undefined, new Set(["/amount"])), undefined);
});

test("review can address 200 aligned rows but can only keep 100", () => {
  const lines = Array.from({ length: 200 }, () => ({ description: "" }));
  const { source, apply } = partial({ kind: "invoice", lines }, lines.map((_, i) => `/lines/${i}/description`));
  const discard = correctObservation(source, { kind: "invoice", lines: [] }, source.files)!;
  assert.deepEqual(apply(discard).data.lines, []);
  const indices = Array.from({ length: 100 }, (_, i) => i * 2 + 1);
  const values = { ...source.data, lines: indices.map((i) => ({ description: String(i) })) };
  const keep = correctObservation(source, values, source.files, indices)!;
  assert.equal(keep.lineChanges?.at(-1)?.index, 199);
  assert.deepEqual(apply(keep).data, values);
  assert.throws(() => apply({ ...keep, addedLines: [{ description: "Extra" }] }), { code: "document-over-limit" });
});
