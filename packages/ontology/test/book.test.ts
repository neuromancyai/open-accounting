import assert from "node:assert/strict";
import { test } from "node:test";
import { chart, invoiceDefaults, postingPairs, readInvoice, receivables, totals, verifyBook } from "../src/index.js";
import {
  calculateVat,
  defaultPostingPresets,
  execute,
  issue,
  settle,
  journal,
  minor,
  outstanding,
  ontology,
  type Book,
  type Sale,
} from "../src/index.js";

const book: Book = {
  company: { name: "Test", seat: "Brno", dic: "CZ11111111", ico: "11111111", registry: "KS Brno, C 1" },
  invoices: [],
  receipts: [],
};
const presets = defaultPostingPresets();
const sale: Sale = {
  postingPreset: { id: presets[0].id, revision: presets[0].revision },
  buyer: { name: "B", seat: "Praha", dic: "CZ22222222" },
  number: "1",
  description: "Servis",
  kind: "service",
  quantity: 2,
  unitNet: "50",
  rate: 21,
  suppliedOn: "2026-01-31",
  issuedOn: "2026-02-15",
  dueOn: "2026-03-01",
};
const issued = execute(book, { type: "issue", data: sale }, presets);
const invoice = issued.invoices[0];
const receipt = { invoiceId: invoice.id, reference: "B1", amount: "20.99", creditedOn: "2026-02-28" };
const partial = execute(issued, { type: "settle", data: receipt });

test("journal orders backdated supplies and receipts by their accounting dates", () => {
  const earlier = { ...sale, number: "2", suppliedOn: "2026-01-02", issuedOn: "2026-01-03" };
  const laterInput = execute(partial, { type: "issue", data: earlier }, presets);
  assert.deepEqual(
    journal.run(laterInput).map((r) => r.entry.postedFrom),
    ["invoice/2", "invoice/1", "bank/B1"],
  );
  assert.equal(laterInput.invoices[0].number, "1");
});

test("time of supply controls VAT and accrual across month boundaries", () => {
  assert.deepEqual(invoice.tax, { taxableOn: "2026-01-31", net: "100.00", rate: 21, vat: "21.00", gross: "121.00" });
  assert.ok(invoice.entry);
  assert.equal(invoice.entry.date, sale.suppliedOn);
  const acrossYear = issue.run(book, { ...sale, suppliedOn: "2025-12-31", issuedOn: "2026-01-02" }, presets);
  assert.equal(acrossYear.entry?.period, "2025");
  assert.deepEqual(
    invoice.entry.lines.map((l) => [l.side, l.accountId, l.amount]),
    [
      ["debit", "receivable", "121.00"],
      ["credit", "service", "100.00"],
      ["credit", "outputVat", "21.00"],
    ],
  );
  assert.equal(book.invoices.length, 0);
});
test("partial credit followed by exact settlement preserves the source", () => {
  assert.equal(outstanding(issued, invoice), "121.00");
  assert.equal(outstanding(partial, invoice), "100.01");
  const paid = execute(partial, { type: "settle", data: { ...receipt, reference: "B2", amount: "100.01" } });
  assert.equal(outstanding(paid, invoice), "0.00");
  assert.equal(paid.receipts[1].entry.lines[1].accountId, "receivable");
  assert.equal(paid.receipts[1].allocation.claimId, invoice.claim.id);
  assert.throws(() => settle.run(paid, { ...receipt, reference: "B3" }), { code: "outside-open-amount" });
});
for (const [changes, code] of [
  [{ rate: 15 }, "unsupported-rate"],
  [{ issuedOn: "2026-02-29" }, "invalid-date"],
  [{ issuedOn: "2026-02-16" }, "issue-deadline-review"],
  [{ issuedOn: "2026-01-30" }, "advance-not-supported"],
  [{ quantity: 0 }, "invalid-quantity"],
  [{ unitNet: "0" }, "positive-amount"],
  [{ buyer: { ...sale.buyer, dic: "X" } }, "unsupported-dic"],
  [{ description: " " }, "required-text"],
] as const)
  test(`issue rejects ${code}`, () => {
    assert.throws(() => issue.run(book, { ...sale, ...changes } as Sale), { code });
  });
test("payment boundaries and duplicate business keys", () => {
  assert.throws(() => issue.run(issued, sale), { code: "duplicate-invoice" });
  assert.throws(() => settle.run(partial, receipt), { code: "duplicate-receipt" });
  assert.throws(() => settle.run(issued, { ...receipt, amount: "121.01" }), { code: "outside-open-amount" });
  assert.equal(settle.run(issued, { ...receipt, creditedOn: "2027-01-01" }).entry.period, "2027");
  assert.throws(() => settle.run(book, receipt), { code: "unknown-invoice" });
});
test("fixed precision, rate boundaries and half-up policy", () => {
  assert.equal(calculateVat.run("0.50", "net", 21, "2026-01-01").vat, "0.11");
  assert.equal(calculateVat.run("112", "gross", 12, "2026-12-31").net, "100.00");
  assert.equal(minor("999999999999999.99"), 99999999999999999n);
  for (const bad of ["1.001", "-1", "1e2", "1,50", ""]) assert.throws(() => minor(bad), { code: "invalid-czk" });
});

test("reject empty documents, invalid line data, mixed rates and undeclared precision", () => {
  for (const [items, code] of [
    [[], "missing-items"],
    [[null], "unsupported-supply"],
    [[sale, { ...sale, quantity: -1 }], "invalid-quantity"],
    [[sale, { ...sale, rate: 12 }], "unsupported-rate"],
  ] as const) {
    assert.throws(() => issue.run(book, { ...sale, items } as unknown as Sale), { code });
  }
  assert.throws(() => issue.run(book, { ...sale, precision: "other" } as unknown as Sale), {
    code: "unsupported-precision",
  });
});

test("settle exactly the rounded receivable, even when it differs from tax-inclusive gross", () => {
  const rounded = execute(book, {
    type: "issue",
    data: { ...sale, quantity: 1, unitNet: "100.10", precision: "koruna" },
  }, presets);
  assert.equal(rounded.invoices[0].tax.gross, "121.12");
  assert.throws(() => settle.run(rounded, { ...receipt, amount: "121.12" }), { code: "outside-open-amount" });
  const paid = execute(rounded, { type: "settle", data: { ...receipt, amount: "121" } });
  assert.equal(outstanding(paid, paid.invoices[0]), "0.00");
});
test("each executable contract has linked provenance and dependencies resolve", () => {
  const ids = new Set(ontology.rules.map((rule) => rule.id));
  for (const rule of ontology.rules) {
    assert.ok(rule.sources.length);
    for (const source of rule.sources) assert.ok(new URL(source.section).hash.startsWith("#p"));
  }
  for (const dep of Object.values(ontology.dependencies).flat()) assert.ok(ids.has(dep));
});

test("open principal and status on either side of the supplied due date", () => {
  const date = "2026-03-01";
  assert.equal(receivables.run(issued, date)[0].status, "unpaid");
  const rows = receivables.run(partial, date);
  assert.equal(rows[0].status, "partial");
  assert.deepEqual(totals.run(rows), { invoiced: "121.00", open: "100.01", paid: "20.99" });
  assert.equal(receivables.run(partial, "2026-03-02")[0].status, "late");
  const paid = execute(partial, { type: "settle", data: { ...receipt, reference: "B2", amount: "100.01" } });
  assert.equal(receivables.run(paid, "2026-03-02")[0].status, "paid");
  assert.deepEqual(totals.run([]), { invoiced: "0.00", open: "0.00", paid: "0.00" });
});

test("verify persisted facts and detect altered calculations or broken links", () => {
  const restored: Book = JSON.parse(JSON.stringify(partial));
  assert.deepEqual(verifyBook.run(restored), { invoices: 1, receipts: 1, purchases: 0 });
  for (const edit of [
    (i: typeof invoice) => (i.tax.vat = "21.01"),
    (i: typeof invoice) => (i.items[0].tax.net = "99.99"),
    (i: typeof invoice) => (i.entry!.lines[1].accountId = "goods"),
    (i: typeof invoice) => (i.claim.invoiceId = "invoice/other"),
    (i: typeof invoice) => (i.claim.original = "120.99"),
    (i: typeof invoice) => (i.entry!.lines[0].side = "credit"),
  ]) {
    const changed = structuredClone(restored);
    edit(changed.invoices[0]);
    assert.throws(() => verifyBook.run(changed), { code: "invoice-inconsistent" });
  }
  const bad = structuredClone(restored);
  bad.receipts[0].allocation.claimId = "other";
  assert.throws(() => verifyBook.run(bad), { code: "settlement-inconsistent" });
  bad.receipts[0].invoiceId = "invoice/other";
  assert.throws(() => verifyBook.run(bad), { code: "unknown-invoice" });
  assert.throws(() => verifyBook.run({ ...restored, invoices: [invoice, invoice] }), { code: "duplicate-invoice" });
  assert.throws(() => verifyBook.run({ ...restored, receipts: [...restored.receipts, ...restored.receipts] }), {
    code: "duplicate-receipt",
  });
});

test("journal pairs reconcile each supported debit group", () => {
  const entry = invoice.entry;
  assert.ok(entry);
  assert.deepEqual(postingPairs.run(entry, chart), [
    { debit: "311000", credit: "602000", amount: "100.00" },
    { debit: "311000", credit: "343021", amount: "21.00" },
  ]);
  assert.throws(() => postingPairs.run({ ...entry, lines: entry.lines.slice(0, 2) }, chart), {
    code: "unsupported-posting-shape",
  });
  assert.throws(() => postingPairs.run({ ...entry, lines: entry.lines.slice(1) }, chart), {
    code: "unsupported-posting-shape",
  });
});

test("caller-defined series and terms can cross the calendar boundary", () => {
  assert.deepEqual(invoiceDefaults(["260100001", "260200999", "260100003", "26011"], "2026-12-26", "2601", 14), {
    number: "260100002",
    issuedOn: "2026-12-26",
    suppliedOn: "2026-12-26",
    dueOn: "2027-01-09",
  });
  assert.throws(() => invoiceDefaults([], "2026-12-26", "2601", -1), { code: "invalid-term" });
  assert.equal(invoiceDefaults(["260199999"], "2026-12-26", "2601", 14).number, "260100001");
});

test("older one-item snapshots retain recorded amounts for verification", () => {
  const { items, ...rest } = invoice;
  const { kind, description, quantity, unitNet } = items[0];
  const snapshot = { ...rest, kind, description, quantity, unitNet };
  const migrated = readInvoice(snapshot);
  assert.deepEqual(migrated.items, items);
  assert.equal(readInvoice(migrated), migrated);
  assert.deepEqual(verifyBook.run({ ...issued, invoices: [migrated] }), { invoices: 1, receipts: 0, purchases: 0 });
  assert.equal(readInvoice({ ...snapshot, tax: { ...invoice.tax, vat: "20.99" } }).items[0].tax.vat, "20.99");
});

test("POHODA received 271100009 amounts, shifted to profile year with synthetic supplier", () => {
  const purchase = {
    number: "271100009",
    document: "201412509",
    supplier: sale.buyer,
    description: "Faktura dodavatele",
    issuedOn: "2026-12-11",
    suppliedOn: "2026-12-11",
    receivedOn: "2026-12-11",
    dueOn: "2026-12-25",
    net: "33150",
    rate: 21 as const,
  };
  const b = execute({ ...book, company: { ...book.company, kind: "osvc" } }, { type: "receive", data: purchase });
  const p = b.purchases![0];
  assert.equal(p.recipient.kind, "osvc");
  assert.deepEqual([p.tax.net, p.tax.vat, p.tax.gross], ["33150.00", "6961.50", "40111.50"]);
  assert.equal(verifyBook.run(b).purchases, 1);
  assert.equal(journal.run(b).length, 0);
  assert.throws(() => execute(b, { type: "receive", data: { ...purchase, number: "other" } }), {
    code: "duplicate-document",
  });
  assert.throws(() => execute(b, { type: "receive", data: purchase }), { code: "duplicate-purchase" });
  assert.throws(() => execute(book, { type: "receive", data: { ...purchase, receivedOn: "2026-12-10" } }), {
    code: "purchase-dates",
  });
  p.tax.gross = "0.00";
  assert.throws(() => verifyBook.run(b), { code: "purchase-inconsistent" });
});
