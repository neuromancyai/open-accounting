import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  emptyEvidence,
  evidenceDirections,
  openBusiness,
  simulate,
  type EvidenceDocument,
  type Observation,
  type WorkState,
  type WorkOperation,
} from "../src/index.js";

function initial(): WorkState {
  return {
    book: {
      company: openBusiness.run({
        kind: "osvc",
        name: "Jan Malý",
        ico: "11111111",
        dic: "CZ11111111",
        seat: "Jihlava",
        registry: "Živnostenský rejstřík",
        periods: [
          { from: null, regime: "tax-records", vatStatus: "payer", vatFilingPeriod: "monthly", expenseMethod: "actual" },
        ],
      }),
      invoices: [],
      receipts: [],
    },
    contacts: [],
    evidence: emptyEvidence(),
  };
}
const capture: WorkOperation = {
  id: randomUUID(),
  command: { type: "evidence", data: { type: "capture", files: [], data: { kind: "unknown" } } },
};
const revision: WorkOperation = {
  id: randomUUID(),
  dependsOn: [capture.id],
  command: {
    type: "evidence",
    data: { type: "revise", document: capture.id, files: [], data: { kind: "invoice", number: "2026/42" } },
  },
};
const plan = (...operations: WorkOperation[]) => ({ title: "Zařadit podklady", operations, sources: [] });

const source = (data: Observation): EvidenceDocument => ({
  id: capture.id,
  status: "pending",
  data,
  links: [],
  files: [],
});

test("source directions constrain domestic financial creation without guessing unknown identities", () => {
  const { company } = initial().book;
  const directions = (data: Partial<Observation>) =>
    evidenceDirections(source({ kind: "invoice", ...data }), company);
  assert.deepEqual(directions({}), ["issued", "received"]);
  assert.deepEqual(directions({ kind: "other" }), ["received"]);
  assert.deepEqual(directions({ kind: "receipt", issuer: company.ico }), []);
  assert.deepEqual(directions({ kind: "order-confirmation" }), []);
  assert.deepEqual(directions({ seller: company.ico, currency: " Kč " }), ["issued"]);
  assert.deepEqual(directions({ buyer: company.ico, currency: "czk" }), ["received"]);
  assert.deepEqual(directions({ seller: "22222222" }), ["received"]);
  assert.deepEqual(directions({ recipientVatId: company.dic }), ["received"]);
  assert.deepEqual(directions({ recipient: company.ico, seller: company.ico }), []);
  assert.deepEqual(directions({ seller: "22222222", buyer: "33333333" }), []);
  assert.deepEqual(directions({ seller: "malformed" }), []);
  assert.deepEqual(directions({ currency: "EUR" }), []);
  assert.deepEqual(directions({ sellerVatId: "DE123456789" }), []);
});

test("financial work records one regular link alongside the document, without creating an attachment", () => {
  const party = { name: "Test", seat: "Jihlava", ico: "22222222", dic: "CZ22222222" };
  const issuedOn = "2026-03-01";
  const common = { description: "Test", number: "26/42", issuedOn, dueOn: issuedOn };
  const evidenceId = capture.id;
  const issue: WorkOperation = {
    id: randomUUID(),
    command: {
      type: "issue",
      evidenceId,
      data: { ...common, buyer: party, kind: "service", unitNet: "10", quantity: 1, rate: 21, suppliedOn: issuedOn },
    },
  };
  const advance: WorkOperation = {
    id: randomUUID(),
    command: {
      type: "advance",
      evidenceId,
      data: { ...common, direction: "issued", party, amount: "10", variableSymbol: "42" },
    },
  };
  const receipt: WorkOperation = {
    id: randomUUID(),
    command: {
      type: "document",
      evidenceId,
      data: { ...common, kind: "receipt", direction: "received", receivedOn: issuedOn, party, amount: "10" },
    },
  };
  function run(doc: EvidenceDocument, operation: WorkOperation) {
    const state = initial();
    state.evidence.documents.push(doc);
    const result = simulate.run(state, plan(operation), "user", 15);
    assert.deepEqual(state.evidence.documents[0].links, []);
    assert.deepEqual(result.preview.effects.map((effect) => effect.kind), [operation.command.type, "link"]);
    assert.equal(result.state.evidence.documents.length, 1);
    const target = { type: "record", id: result.records[0].result.id };
    assert.deepEqual(result.entries, [
      { id: operation.id, actor: "user", at: 15, action: { type: "link", document: evidenceId, target } },
    ]);
    assert.deepEqual(result.state.evidence.documents[0].links, [target]);
  }
  const invoice = source({ kind: "invoice", buyer: party.ico, number: common.number });
  run(invoice, issue);
  const disputed = { ...invoice, unresolved: ["/amount"] };
  assert.deepEqual(evidenceDirections(disputed, initial().book.company), []);
  assert.throws(() => run(disputed, issue), { code: "recognition-unresolved" });
  const state = initial();
  state.evidence.documents.push(disputed);
  const draft = simulate.run(state, { ...plan(), sources: [evidenceId] }, "user", 15);
  assert.deepEqual(draft.preview.sources, [disputed]);
  run(source({ kind: "advance" }), advance);
  run(source({ kind: "receipt" }), receipt);
  const invalid: EvidenceDocument[] = [
    { ...invoice, status: "archived" },
    { ...invoice, attachedTo: "purchase/PF-2" },
    { ...invoice, links: [{ type: "record", id: "invoice/other" }] },
    source({ kind: "invoice", number: "different" }),
    source({ kind: "invoice", recipientVatId: "CZ33333333" }),
    source({ kind: "invoice", currency: "EUR" }),
    source({ kind: "advance" }),
  ];
  for (const doc of invalid) assert.throws(() => run(doc, issue), { code: "document-link" });
  const conflicting = { ...issue, command: { ...issue.command, supplyId: randomUUID() } };
  assert.throws(() => run(invoice, conflicting), { code: "document-link" });
});

test("preview composes dependent operations without changing the input or relying on the reviewer's identity", () => {
  const state = initial();
  const input = plan(capture, revision);
  const a = simulate.run(state, input, "assistant", 10);
  const b = simulate.run(state, input, "accountant", 20);
  assert.deepEqual(a.preview, b.preview);
  assert.equal(b.entries[1].actor, "accountant");
  assert.equal(b.entries[1].at, 20);
  assert.equal(b.state.evidence.documents[0].data.number, "2026/42");
  assert.deepEqual(a.preview.effects[0].after, a.preview.effects[1].before);
  assert.deepEqual(state.evidence, emptyEvidence());
  const dependent = { ...plan(), sources: [capture.id] };
  assert.throws(() => simulate.run(state, dependent, "reviewer", 30), { code: "document-link" });
  assert.deepEqual(simulate.run(b.state, dependent, "reviewer", 30).preview.sources, b.state.evidence.documents);
});
test("a failed suffix, duplicate ID or missing prerequisite leaves no partial change", () => {
  const state = initial();
  const before = structuredClone(state);
  for (const operations of [
    [capture, capture],
    [revision, capture],
    [capture, { ...revision, dependsOn: [revision.id] }],
  ]) {
    assert.throws(() => simulate.run(state, plan(...operations), "user", 0), { code: "invalid-dependency" });
  }
  const bad = {
    ...revision,
    command: {
      type: "evidence",
      data: { type: "revise", document: randomUUID(), files: [], data: { kind: "invoice" } },
    },
  };
  assert.throws(() => simulate.run(state, { ...plan(capture), operations: [capture, bad] }, "user", 0), {
    code: "document-link",
  });
  assert.deepEqual(state, before);
});
