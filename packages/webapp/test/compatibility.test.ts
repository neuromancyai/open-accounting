import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateVat, invoiceDefaults, receivables, issue, settle, outstanding, remainingPrincipal, type Basis, type Rate, type Book } from "@open-accounting/ontology";
import { example } from "./sample.js";
import { pairs } from "../src/display.js";

// Observations in docs/reconnaissance/pohoda/screenshots/dialog-danova-kalkulacka-{050,112,vypocet}.jpg.
// Only compare arithmetic. The sample company uses a different year.
const observed: [string, Basis, Rate, string, string, string][] = [
  ["0.50", "net", 12, "0.50", "0.06", "0.56"],
  ["0.50", "net", 21, "0.50", "0.11", "0.61"],
  ["0.50", "gross", 12, "0.45", "0.05", "0.50"],
  ["0.50", "gross", 21, "0.41", "0.09", "0.50"],
  ["112", "net", 12, "112.00", "13.44", "125.44"],
  ["112", "net", 21, "112.00", "23.52", "135.52"],
  ["112", "gross", 12, "100.00", "12.00", "112.00"],
  ["112", "gross", 21, "92.56", "19.44", "112.00"],
  ["121", "net", 12, "121.00", "14.52", "135.52"],
  ["121", "net", 21, "121.00", "25.41", "146.41"],
  ["121", "gross", 12, "108.04", "12.96", "121.00"],
  ["121", "gross", 21, "100.00", "21.00", "121.00"],
];
for (const [amount, basis, rate, net, vat, gross] of observed) {
  test(`POHODA VAT calculator ${amount} ${basis} ${rate}%`, () => {
    const result = calculateVat.run(amount, basis, rate, "2026-12-23");
    assert.deepEqual([result.net, result.vat, result.gross], [net, vat, gross]);
  });
}

// For records from the 2027 demonstration set, shift dates back one year for arithmetic
// comparisons. Do not select or certify a legal profile for 2027.
const book: Book = { company: example().company, invoices: [], receipts: [] };
const defaults = {
  buyer: { name: "Test", seat: "Brno", dic: "CZ11111111" },
  suppliedOn: "2026-12-23", issuedOn: "2026-12-23", dueOn: "2027-01-06",
  rate: 21, precision: "koruna", kind: "service", quantity: 1, description: "Služba",
} as const;

test("POHODA leaves the series in place after manual overrides and leaves a collision blank", () => {
  const saved = Array.from({ length: 14 }, (_, i) => String(270100001 + i));
  const next = () => invoiceDefaults(saved, "2026-12-26", "2701", 14).number;
  assert.equal(next(), "270100015");
  saved.push("ZKTEST77");
  assert.equal(next(), "270100015");
  saved.push("270100016");
  assert.equal(next(), "270100015");
  saved.push("270100015");
  assert.equal(next(), "");
});

test("Unsaved draft on 26 December 2026", () => {
  const invoice = issue.run(book, { ...defaults, precision: "haler", unitNet: "100.50", number: "270100015",
    suppliedOn: "2026-12-26", issuedOn: "2026-12-26", dueOn: "2027-01-09" });
  assert.equal(invoice.tax.vat, "21.11");
  assert.equal(invoice.claim.original, "121.61");
});

test("Novák VAT settings distinguish the two analytical accounts", () => {
  for (const [rate, account] of [[12, "343012"], [21, "343021"]] as const) {
    const invoice = issue.run(book, { ...defaults, rate, unitNet: "100", number: "1" });
    assert.equal(pairs(invoice)[1].credit, account);
  }
});

test("260100014 – exact 2026 header and whole-crown half-up tie, no inference about historic postings", () => {
  const invoice = issue.run(book, { ...defaults, number: "260100014", unitNet: "7397.11",
    suppliedOn: "2026-10-10", issuedOn: "2026-10-10", dueOn: "2026-10-24" });
  assert.deepEqual([invoice.tax.vat, invoice.tax.gross, invoice.claim.original], ["1553.39", "8950.50", "8951.00"]);
  assert.equal(receivables.run({ ...book, invoices: [invoice] }, invoice.dueOn)[0].status, "unpaid");
  assert.equal(receivables.run({ ...book, invoices: [invoice] }, "2026-10-25")[0].status, "late");
});

test("270100014 – five item rows, two revenue accounts and all five posting pairs", () => {
  const invoice = issue.run(book, { ...defaults, number: "270100014", items: [
    { kind: "goods", description: "Z100", quantity: 15, unitNet: "1188" },
    { kind: "goods", description: "Z120", quantity: 15, unitNet: "1440" },
    { kind: "goods", description: "STM", quantity: 3, unitNet: "1848" },
    { kind: "service", description: "Montáž", quantity: 2, unitNet: "850" },
    { kind: "service", description: "Dopravné", quantity: 30, unitNet: "10" },
  ] });
  assert.deepEqual(invoice.items.map(item => item.tax.vat), ["3742.20", "4536.00", "1164.24", "357.00", "63.00"]);
  assert.deepEqual([invoice.tax.net, invoice.tax.vat, invoice.tax.gross, invoice.claim.original],
    ["46964.00", "9862.44", "56826.44", "56826.00"]);
  assert.equal(receivables.run({ ...book, invoices: [invoice] }, "2026-12-26")[0].status, "unpaid");
  assert.deepEqual(pairs(invoice), [
    { debit: "311000", credit: "604000", amount: "44964.00" },
    { debit: "311000", credit: "343021", amount: "9442.44" },
    { debit: "311000", credit: "602000", amount: "2000.00" },
    { debit: "311000", credit: "343021", amount: "420.00" },
    { debit: "548000", credit: "311000", amount: "0.44" },
  ]);
});

test("270100002 → KB0030002 – statement date is distinct from posting date", () => {
  const invoice = issue.run(book, { ...defaults, number: "270100002", unitNet: "39729.38",
    suppliedOn: "2026-02-11", issuedOn: "2026-02-11", dueOn: "2026-03-03" });
  assert.deepEqual(pairs(invoice), [
    { debit: "311000", credit: "602000", amount: "39729.38" },
    { debit: "311000", credit: "343021", amount: "8343.17" },
    { debit: "311000", credit: "648000", amount: "0.45" },
  ]);
  const issued = { ...book, invoices: [invoice] };
  const receipt = settle.run(issued, { reference: "KB0030002", invoiceId: invoice.id,
    amount: "48073", creditedOn: "2026-03-17", statementOn: "2026-03-31" });
  assert.deepEqual(pairs(receipt), [{ debit: "221001", credit: "311000", amount: "48073.00" }]);
  assert.equal(receipt.entry.date, "2026-03-17");
  assert.equal(receipt.statementOn, "2026-03-31");
  const paid = { ...issued, receipts: [receipt] };
  assert.equal(outstanding(paid, invoice), "0.00");
  assert.equal(receivables.run({ ...paid, invoices: [invoice] }, "2026-03-31")[0].status, "paid");
});

test("270100006 – match invoice amounts, flag the earlier bank credit outside the current profile", () => {
  const invoice = issue.run(book, { ...defaults, number: "270100006", unitNet: "477956.76",
    suppliedOn: "2026-05-20", issuedOn: "2026-05-20", dueOn: "2026-06-03" });
  assert.equal(invoice.tax.vat, "100370.92");
  assert.equal(invoice.claim.original, "578328.00");
  assert.deepEqual(pairs(invoice).at(-1), { debit: "311000", credit: "648000", amount: "0.32" });
  const issued = { ...book, invoices: [invoice] };
  const receipt = { reference: "KB0040003", invoiceId: invoice.id, amount: "300000", creditedOn: "2026-05-10" };
  assert.throws(() => settle.run(issued, receipt), { code: "advance-not-supported" });
  // Synthetic timing control for the same principal, separate from the observed credit date.
  const after = settle.run(issued, { ...receipt, creditedOn: "2026-05-21" });
  assert.equal(outstanding({ ...issued, receipts: [after] }, invoice), "278328.00");
});

test("270100001 – allocated cash principal only, no simulated bank posting", () => {
  const invoice = issue.run(book, { ...defaults, number: "270100001", unitNet: "35568", kind: "goods",
    suppliedOn: "2026-01-30", issuedOn: "2026-01-30", dueOn: "2026-02-13" });
  assert.equal(invoice.claim.original, "43037.00");
  assert.equal(remainingPrincipal(invoice.claim, [
    { claimId: invoice.claim.id, movementId: "27HP00001", amount: "42326.00" },
  ]), "711.00");
});

test("260100007 – observed amounts and the missing buyer DIČ boundary", () => {
  const tax = calculateVat.run("2437.50", "net", 21, "2026-06-30");
  assert.equal(tax.vat, "511.88");
  assert.equal(tax.gross, "2949.38");
  const invoice = issue.run(book, { ...defaults, number: "260100007", unitNet: tax.net,
    suppliedOn: "2026-06-30", issuedOn: "2026-06-30", dueOn: "2026-07-14",
    buyer: { ...defaults.buyer, dic: "" } });
  assert.equal(invoice.buyer.dic, "");
  assert.deepEqual(invoice.tax, tax);
});
