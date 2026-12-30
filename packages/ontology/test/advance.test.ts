import assert from "node:assert/strict";
import { test } from "node:test";
import {
  execute,
  recordAdvance,
  advanceTaxPoint,
  finalAdvanceBase,
  Book,
  verifyBook,
  journal,
  receivables,
  NumberSeries,
  defaultSeries,
  suggestNumber,
  legislation,
  law,
  type AdvanceRequest,
} from "../src/index.js";
const book: Book = {
  company: { name: "Test", seat: "Brno", dic: "CZ11111111", ico: "11111111", registry: "KS Brno, C 1" },
  invoices: [],
  receipts: [],
};
const request = {
  direction: "issued",
  number: "260800001",
  party: { name: "Partner", seat: "Brno", dic: "" },
  description: "Služby",
  amount: "10000",
  variableSymbol: "00123",
  issuedOn: "2026-05-07",
  dueOn: "2026-05-21",
} as const satisfies AdvanceRequest;
const incoming = { ...request, direction: "received", receivedOn: "2026-05-08", document: "ZP-165798" } as const;
const first = execute(book, { type: "advance", data: request });
const both = execute(first, { type: "advance", data: incoming });

test("requests are independently numbered, non-posting and excluded from open items", () => {
  const restored = Book.parse(JSON.parse(JSON.stringify(both)));
  assert.equal(restored.advances!.length, 2);
  assert.equal(restored.advances![0].amount, "10000.00");
  assert.equal(restored.advances![0].variableSymbol, "00123");
  assert.deepEqual(journal.run(restored), []);
  assert.deepEqual(receivables.run(restored, "2026-05-22"), []);
  assert.doesNotThrow(() => verifyBook.run(restored));
  assert.throws(() => verifyBook.run({ ...both, advances: [{ ...both.advances![0], id: "invoice/1" }] }), {
    code: "advance-inconsistent",
  });
  assert.throws(() => recordAdvance.run(both, request), { code: "duplicate-advance" });
  assert.throws(() => recordAdvance.run(both, { ...incoming, number: "another" }), { code: "duplicate-document" });
  assert.throws(() => recordAdvance.run(book, { ...request, amount: "0.00" }), { code: "positive-amount" });
  assert.throws(() => recordAdvance.run(book, { ...request, variableSymbol: "abc" }), {
    code: "invalid-variable-symbol",
  });
  assert.throws(() => recordAdvance.run(book, { ...incoming, receivedOn: "2026-05-06" }), { code: "purchase-dates" });
  const incomplete = { ...book, company: { ...book.company, registry: undefined } };
  assert.throws(() => recordAdvance.run(incomplete, request), { code: "missing-registration" });
  assert.doesNotThrow(() => recordAdvance.run(incomplete, incoming));
});
test("§ 20a and § 28 distinguish a request from a payment for a sufficiently specified supply", () => {
  assert.ok(legislation.get(advanceTaxPoint.schema)?.sources.includes(law.advanceTiming));
  const none = { taxableOn: null, requiresAdvanceTaxDocument: false };
  const payment = {
    type: "payment-before-supply",
    receivedOn: "2026-05-10",
    subjectKnown: true,
    rateKnown: true,
    placeKnown: true,
  } as const;
  assert.deepEqual(advanceTaxPoint.run({ type: "request" }), none);
  for (const key of ["subjectKnown", "rateKnown", "placeKnown"])
    assert.deepEqual(advanceTaxPoint.run({ ...payment, [key]: false }), none);
  assert.deepEqual(advanceTaxPoint.run(payment), { taxableOn: payment.receivedOn, requiresAdvanceTaxDocument: true });
  assert.throws(() => advanceTaxPoint.run({ ...payment, receivedOn: "2026-02-29" }), { code: "invalid-date" });
});
test("§ 37a subtracts recognized bases exactly, including overpayment", () => {
  for (const [supplyBase, result] of [
    ["150", "49.99"],
    ["100.01", "0.00"],
    ["100", "-0.01"],
  ]) {
    assert.equal(finalAdvanceBase.run({ supplyBase, declaredBases: ["80.02", "19.99"] }), result);
  }
});
test("series respect prefixes, starting floors, historical maxima and exhaustion", () => {
  const series = defaultSeries();
  assert.equal(suggestNumber.run(both, "issuedAdvance", series), "260800002");
  assert.equal(suggestNumber.run(both, "receivedAdvance", series), "261800001");
  const advance = series.find((rule) => rule.id === "issuedAdvance")!;
  Object.assign(advance, { template: "ZV/{N:5}", first: 17, reset: "never" });
  assert.equal(suggestNumber.run(both, "issuedAdvance", series), "ZV/00017");
  assert.ok(!NumberSeries.safeParse([...series, { ...advance, id: "copy" }]).success);
  assert.ok(!NumberSeries.safeParse([...series, { ...advance, id: "empty", template: " " }]).success);
  advance.first = 99999;
  const last = execute(both, { type: "advance", data: { ...request, number: "ZV/99999" } });
  assert.throws(() => suggestNumber.run(last, "issuedAdvance", series), { code: "number-series-exhausted" });
});
