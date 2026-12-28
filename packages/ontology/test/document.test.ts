import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Book,
  defaultSeries,
  documentRows,
  execute,
  journal,
  recordDocument,
  receive,
  saveContact,
  suggestNumber,
  verifyBook,
  updateVatHistory,
  periodsOf,
} from "../src/index.js";
const book: Book = {
  company: { name: "Test", seat: "Brno", dic: "CZ11111111", ico: "11111111", registry: "KS Brno, C 1" },
  invoices: [],
  receipts: [],
};
const party = { name: "Partner", seat: "Praha", dic: "CZ22222222", ico: "22222222" };
const issuedOn = "2026-03-04",
  dueOn = "2026-03-18";
const base = { party, issuedOn, direction: "issued", description: "Dodávka" } as const;
const request = execute(book, {
  type: "advance",
  data: { ...base, number: "Z1", amount: "121", variableSymbol: "123", dueOn },
});
const tax = {
  ...base,
  number: "260100001",
  kind: "advance-tax",
  originalId: request.advances![0].id,
  net: "100.00",
  rate: 21,
  taxableOn: issuedOn,
} as const;
const declared = execute(request, { type: "document", data: tax });
const final = {
  ...base,
  number: "260100002",
  kind: "final" as const,
  rate: 21 as const,
  net: "150",
  taxableOn: issuedOn,
  advanceIds: [declared.supporting![0].id],
};
test("§ 37a applies a declared tax base once and never treats the request as a settlement", () => {
  const saved = execute(declared, { type: "document", data: final });
  const restored = Book.parse(JSON.parse(JSON.stringify(saved)));
  assert.equal(restored.supporting![1].total, "60.50");
  assert.deepEqual(restored.supporting![1].difference, { base: "50.00", vat: "10.50" });
  assert.deepEqual(restored.supporting![1].referenceNumbers, ["260100001"]);
  assert.equal(suggestNumber.run(restored, "invoice", defaultSeries()), "260100003");
  assert.equal(journal.run(restored).length, 0);
  assert.equal(restored.receipts.length, 0);
  assert.doesNotThrow(() => verifyBook.run(restored));
  assert.equal(recordDocument.run(declared, { ...final, net: "100" }).total, "0.00");
  assert.throws(() => recordDocument.run(declared, { ...final, net: "99" }), { code: "document-over-limit" });
  assert.throws(() => recordDocument.run(saved, { ...final, number: "3" }), { code: "document-link" });
  assert.throws(
    () => recordDocument.run(declared, { ...final, advanceIds: [...final.advanceIds, ...final.advanceIds] }),
    { code: "document-link" },
  );
  assert.throws(() => recordDocument.run(declared, { ...final, rate: 12 }), { code: "document-link" });
  assert.throws(() => recordDocument.run(request, { ...tax, party: { ...party, ico: "33333333" } }), {
    code: "document-link",
  });
  assert.throws(() => recordDocument.run(request, { ...tax, issuedOn: "2026-04-04" }), {
    code: "issue-deadline-review",
  });
  const previous = periodsOf(book.company).map(({ from, vatStatus }) => ({ from, vatStatus }));
  assert.throws(
    () => updateVatHistory.run(declared, { previous, periods: [{ from: previous[0].from, vatStatus: "non-payer" }] }),
    { code: "invoiced-vat-status" },
  );
});
test("§ 45 records signed corrections and reverses the original per-line tax on cancellation", () => {
  const item = { kind: "service" as const, quantity: 1, unitNet: "0.03", description: "Práce" };
  const issued = execute(book, {
    type: "issue",
    data: { number: "FV1", buyer: party, issuedOn, dueOn, suppliedOn: issuedOn, items: [item, item], rate: 21 },
  });
  const correction = {
    ...base,
    kind: "correction",
    number: "O1",
    description: "Vrácení",
    taxableOn: issuedOn,
    originalId: issued.invoices[0].id,
    rate: 21,
    net: "0.06",
    change: "decrease",
  } as const;
  const saved = execute(issued, { type: "document", data: correction });
  assert.equal(saved.invoices[0].tax.gross, "0.08");
  assert.equal(saved.supporting![0].total, "-0.08");
  assert.deepEqual(saved.supporting![0].referenceNumbers, ["FV1"]);
  assert.throws(() => recordDocument.run(saved, { ...correction, number: "O2" }), { code: "document-over-limit" });
  assert.throws(() => recordDocument.run(issued, { ...correction, rate: 12 }), { code: "document-link" });
  assert.doesNotThrow(() => verifyBook.run(saved));
  assert.throws(() => verifyBook.run({ ...saved, supporting: [{ ...saved.supporting![0], total: "0.00" }] }), {
    code: "document-inconsistent",
  });
});
test("supplier lines reconcile against the supplied total and incoming number, with independent receipts", () => {
  const input = {
    supplier: party,
    number: "P1",
    document: "D1",
    issuedOn,
    suppliedOn: issuedOn,
    dueOn,
    receivedOn: issuedOn,
    description: "Materiál",
    lines: [
      { description: "Materiál", quantity: 2, unitNet: "12.30" },
      { description: "Doprava", quantity: 1, unitNet: "5.40" },
    ],
    net: "30",
    rate: 21,
    variableSymbol: "000123",
    bankAccount: "123/0100",
  } as const;
  const purchase = { ...input, lines: [...input.lines] };
  const saved = execute(book, { type: "receive", data: purchase });
  assert.equal(saved.purchases![0].bankAccount, "123/0100");
  assert.equal(documentRows(saved)[0].amount, "36.30");
  assert.match(documentRows(saved)[0].description, /Doprava/);
  assert.throws(() => receive.run(book, { ...purchase, net: "40" }), { code: "purchase-inconsistent" });
  const receipt = {
    ...base,
    kind: "receipt",
    direction: "received",
    number: "P2",
    amount: "20",
    receivedOn: issuedOn,
  } as const;
  assert.throws(() => recordDocument.run(saved, { ...receipt, document: "D1" }), { code: "duplicate-document" });
  const both = execute(saved, { type: "document", data: receipt });
  assert.equal(documentRows(both).length, 2);
  assert.throws(() => receive.run(both, { ...purchase, number: "P2" }), { code: "duplicate-purchase" });
  assert.doesNotThrow(() => verifyBook.run(both));
  assert.equal(both.receipts.length, 0);
});
test("subject contacts can be edited without duplicating an IČO", () => {
  const input = { ...party, role: "both" as const };
  const existing = { ...input, id: "799280cc-dee1-4bf8-a38c-f3af271d7bee" };
  assert.throws(() => saveContact.run([existing], input), { code: "duplicate-contact" });
  assert.equal(saveContact.run([existing], { ...input, name: "New" }, existing.id).name, "New");
});
