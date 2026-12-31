import { test } from "node:test";
import assert from "node:assert/strict";
import {
  businessPeriods,
  completeDeclaration,
  declarationRequirements,
  defaultPostingPresets,
  documentRegistration,
  execute,
  incomeBasis,
  incomeRecords,
  minimumAccountingDuration,
  openBusiness,
  periodAt,
  periodsOf,
  projectBook,
  simpleAccountingCriteria,
  verifyBook,
  updateVatHistory,
  vatHistoryOf,
  type Book,
  type NewCompany,
  type Sale,
  type SubjectPeriod,
} from "../src/index.js";

const januaryBase = {
  from: null,
  regime: "tax-records",
  expenseMethod: "actual",
} as const;
const january: SubjectPeriod = { ...januaryBase, vatStatus: "payer", vatFilingPeriod: "monthly" };
const osvc: NewCompany = {
  kind: "osvc",
  name: "Jan Malý",
  ico: "11111111",
  dic: "CZ11111111",
  seat: "Jihlava",
  registry: "Živnostenský rejstřík",
  periods: [january],
};
const service = {
  number: "1",
  buyer: { name: "B", seat: "Brno", dic: "" },
  description: "Servis",
  suppliedOn: "2026-01-31",
  issuedOn: "2026-01-31",
  dueOn: "2026-02-14",
  unitNet: "100",
  kind: "service",
  quantity: 1,
  rate: 21,
} satisfies Sale;

test("wizard requirements follow the full VAT history, including identified persons", () => {
  const ask = declarationRequirements.run;
  assert.deepEqual(ask("company", "accounting", ["non-payer"]), {
    expenses: false,
    requireDic: false,
    allowFlatTax: false,
  });
  assert.deepEqual(ask("osvc", "tax-records", ["identified-person"]), {
    expenses: true,
    requireDic: true,
    allowFlatTax: true,
  });
  assert.deepEqual(ask("osvc", "accounting", ["non-payer", "payer", "non-payer"]), {
    expenses: true,
    requireDic: true,
    allowFlatTax: false,
  });
});

test("only legacy books receive the old payer and double-entry defaults", () => {
  const { periods, ...legacy } = osvc;
  assert.deepEqual(periodsOf(legacy), [
    { from: january.from, vatStatus: "payer", vatFilingPeriod: "monthly", regime: "accounting" },
  ]);
  assert.throws(() => openBusiness.run(legacy as NewCompany), { code: "missing-period" });
  const prior = execute({ company: legacy, receipts: [], invoices: [] }, { type: "issue", data: service });
  const completed = completeDeclaration.run(legacy, { regime: "accounting", expenseMethod: "actual" });
  assert.equal(verifyBook.run({ ...prior, company: { ...legacy, periods: completed } }).invoices, 1);
});

test("a year-end unpaid sale stays in revenue and claims but has no bank income in that year", () => {
  const book = create(osvc, { ...service, suppliedOn: "2026-12-31", issuedOn: "2026-12-31", dueOn: "2027-01-14" });
  const view = projectBook.run(book);
  assert.equal(view.revenue[0].amount, "100.00");
  assert.equal(view.claims[0].amount, "121.00");
  assert.deepEqual(incomeRecords.run(book).sales, []);
});
const presets = defaultPostingPresets();
const create = (input: NewCompany, data: Sale = service) =>
  execute(
    {
      company: openBusiness.run(input),
      invoices: [],
      receipts: [],
    },
    { type: "issue", data: { ...data, postingPreset: { id: presets[0].id, revision: presets[0].revision } } },
    presets,
  );
const pay = (book: Book, amount: string, creditedOn: string) =>
  execute(book, {
    type: "settle",
    data: { amount, creditedOn, reference: creditedOn, invoiceId: "invoice/1" },
  });

test("business forms exclude simple accounting and companies cannot choose tax records or percentage expenses", () => {
  for (const kind of ["company", "osvc"] as const) {
    assert.throws(() => businessPeriods.run(kind, [{ ...january, regime: "simple-accounting" }]), {
      code: "invalid-regime",
    });
  }
  assert.throws(() => openBusiness.run({ ...osvc, kind: "company" }), { code: "invalid-regime" });
  assert.throws(
    () => businessPeriods.run("company", [{ ...january, regime: "accounting", expenseMethod: "percentage" }]),
    { code: "invalid-expenses" },
  );
  assert.throws(() => businessPeriods.run("osvc", []), { code: "missing-period" });
  assert.throws(() => businessPeriods.run("osvc", [{ ...january, vatStatus: "invalid" } as unknown as SubjectPeriod]), {
    code: "invalid-vat-status",
  });
});

test("§ 1f criteria and § 4 minimum duration are separate necessary conditions", () => {
  const limits = { form: "association", lastClosedIncome: "3000000", assets: "3000000", vatPayer: false } as const;
  assert.ok(simpleAccountingCriteria.run(limits));
  for (const change of [
    { vatPayer: true },
    { form: "other" as const },
    { lastClosedIncome: "3000000.01" },
    { assets: "3000000.01" },
  ])
    assert.equal(simpleAccountingCriteria.run({ ...limits, ...change }), false);
  assert.equal(minimumAccountingDuration.run(4, false), false);
  assert.equal(minimumAccountingDuration.run(5, false), true);
  assert.equal(minimumAccountingDuration.run(2, true), true);
  assert.throws(() => minimumAccountingDuration.run(-1, false));
});

test("invoice first, then complete the declaration without rewriting any recorded facts", () => {
  const pending = { ...osvc, periods: [{ ...january, regime: "undecided", expenseMethod: undefined } as const] };
  const book = create(pending);
  assert.equal(projectBook.run(book).journalUse, "internal");
  assert.throws(() => incomeRecords.run(book), { code: "missing-declaration" });
  const periods = completeDeclaration.run(pending, { regime: "tax-records" });
  const chosen = { ...pending, periods };
  assert.throws(() => completeDeclaration.run(chosen, { regime: "accounting" }), { code: "regime-transition" });
  assert.throws(() => incomeBasis.run(chosen), { code: "missing-declaration" });
  const company = {
    ...chosen,
    periods: completeDeclaration.run(chosen, { regime: "tax-records", expenseMethod: "actual" }),
  };
  assert.equal(verifyBook.run({ ...book, company }).invoices, 1);
  assert.equal(incomeBasis.run(company), "tax-records");
  assert.throws(() => completeDeclaration.run(company, { regime: "tax-records", expenseMethod: "percentage" }), {
    code: "declaration-complete",
  });
  assert.equal(book.company.periods![0].regime, "undecided");
});

test("same postings, January accrual and output VAT, February bank income, open claims at each cut-off", () => {
  const paid = pay(pay(create(osvc), "20", "2026-02-02"), "101", "2026-02-03");
  const accrual = { ...paid, company: { ...osvc, periods: [{ ...january, regime: "accounting" } as const] } };
  const januaryView = projectBook.run(paid, "2026-01-31");
  assert.deepEqual(januaryView.revenue, [{ invoiceId: "invoice/1", date: "2026-01-31", amount: "100.00" }]);
  assert.deepEqual(januaryView.cash, []);
  assert.equal(januaryView.outputVat[0].vat, "21.00");
  assert.equal(januaryView.claims[0].amount, "121.00");
  assert.equal(projectBook.run(paid, "2026-02-02").claims[0].amount, "101.00");
  assert.deepEqual(projectBook.run(paid).claims, []);
  assert.deepEqual(projectBook.run(accrual).entries, projectBook.run(paid).entries);
  assert.equal(projectBook.run(accrual).journalUse, "accounting");
  assert.deepEqual(incomeRecords.run(accrual).sales, januaryView.revenue);
  assert.deepEqual(incomeRecords.run(paid).sales, projectBook.run(paid).cash);
  assert.deepEqual(
    projectBook.run(paid).cash.map((p) => [p.vat, p.income]),
    [
      ["20.00", "0.00"],
      ["1.00", "100.00"],
    ],
  );
  assert.equal(verifyBook.run(paid).receipts, 2);
});

test("percentage expenses use income records even with books, flat tax remains distinct", () => {
  const percent = { ...january, regime: "accounting", expenseMethod: "percentage" } as const;
  assert.equal(incomeBasis.run({ ...osvc, periods: [percent] }), "income-and-claims");
  const flat = { ...januaryBase, expenseMethod: undefined, flatTax: true } as const;
  assert.throws(() => businessPeriods.run("osvc", [{ ...flat, vatStatus: "payer", vatFilingPeriod: "monthly" }]), {
    code: "invalid-flat-tax",
  });
  assert.equal(
    incomeBasis.run({ ...osvc, periods: [{ ...flat, vatStatus: "identified-person" }] }),
    "flat-tax-records",
  );
  assert.throws(() => businessPeriods.run("osvc", [{ ...flat, vatStatus: "non-payer", expenseMethod: "percentage" }]), {
    code: "invalid-flat-tax",
  });
});

test("§ 50 domestic exemption has no VAT rate, tax point, 15-day VAT check or 343 posting", () => {
  for (const vatStatus of ["non-payer", "identified-person"] as const) {
    const unit = { ...osvc, periods: [{ ...januaryBase, vatStatus }], dic: vatStatus === "non-payer" ? "" : osvc.dic };
    const book = create(unit, { ...service, rate: null, issuedOn: "2026-03-01", dueOn: "2026-03-20" });
    assert.equal(book.invoices[0].tax.taxableOn, null);
    assert.equal(book.invoices[0].claim.original, "100.00");
    assert.equal(book.invoices[0].entry?.lines.length, 2);
    assert.deepEqual(projectBook.run(book).outputVat, []);
    assert.equal(verifyBook.run(book).invoices, 1);
    assert.throws(() => create(unit), { code: "vat-not-applicable" });
  }
  assert.throws(() => create(osvc, { ...service, rate: null }), { code: "unsupported-rate" });
  assert.throws(() => create({ ...osvc, dic: "" }), { code: "required-text" });
});

test("VAT history is strictly ordered and applies on the supply date, independently of annual settings", () => {
  const nonpayer = { ...januaryBase, vatStatus: "non-payer" } as const;
  const february = { ...january, from: "2026-02-01" };
  const changed = { ...osvc, periods: [nonpayer, february] };
  assert.equal(periodAt(changed, "2026-01-01").vatStatus, "non-payer");
  const firstDay = { ...osvc, periods: [nonpayer, { ...january, from: "2026-01-01" }] };
  assert.equal(periodAt(firstDay, "2026-01-01").vatStatus, "payer");
  assert.equal(periodAt(changed, "2026-02-01").vatStatus, "payer");
  const before = create(changed, { ...service, issuedOn: "2026-02-02", rate: null });
  const after = execute(before, {
    type: "issue",
    data: { ...service, number: "2", suppliedOn: february.from, issuedOn: february.from },
  });
  assert.equal(projectBook.run(after).outputVat.length, 1);
  assert.equal(verifyBook.run(after).invoices, 2);
  assert.throws(() => businessPeriods.run("osvc", [nonpayer, january]), { code: "invalid-period" });
  assert.throws(() => businessPeriods.run("osvc", [february]), { code: "invalid-period" });
  assert.throws(() => businessPeriods.run("osvc", [january, { ...february, regime: "accounting" }]), {
    code: "regime-transition",
  });
  assert.equal(periodAt(changed, "2027-01-01").vatStatus, "payer");
});

test("received document follows the supplier's VAT and never creates an inferred expense or deduction", () => {
  const purchase = {
    ...service,
    receivedOn: service.issuedOn,
    document: "FV001",
    supplier: service.buyer,
    rate: null,
    net: "100",
  };
  const book = execute({ company: osvc, invoices: [], receipts: [] }, { type: "receive", data: purchase });
  assert.equal(verifyBook.run(book).purchases, 1);
  const view = projectBook.run(book);
  assert.deepEqual(view.purchases, [{ purchaseId: "purchase/1", amount: "100.00" }]);
  assert.deepEqual([view.cash, view.entries, view.outputVat], [[], [], []]);
  assert.throws(() => execute(book, { type: "receive", data: { ...purchase, number: "2" } }), {
    code: "duplicate-document",
  });
  const other = execute(book, {
    type: "receive",
    data: { ...purchase, number: "2", supplier: { ...purchase.supplier, name: "C" } },
  });
  assert.equal(verifyBook.run(other).purchases, 2);
});

test("registration is needed at issue time and stays frozen on each document", () => {
  const { registry, ...pending } = osvc;
  const company = openBusiness.run(pending);
  const empty = { company, invoices: [], receipts: [] };
  const command = { type: "issue" as const, data: service };
  assert.throws(() => execute(empty, command), { code: "missing-registration" });
  const issued = execute({ ...empty, company: { ...company, registry: { type: "trade" } } }, command);
  const registration = { type: "commercial" as const, court: "KSBR", section: "C", entry: "123" };
  const edited = { ...issued, company: { ...company, registry: registration } };
  assert.equal(
    documentRegistration.run(issued.invoices[0].issuer.registry),
    "Podnikatel je zapsán v živnostenském rejstříku",
  );
  assert.match(documentRegistration.run(edited.company.registry), /KSBR, oddíl C, vložka 123/);
  assert.equal(verifyBook.run(edited).invoices, 1);
});

test("a VAT filing period is required for payers and forbidden for other statuses", () => {
  const book = create(osvc);
  const previous = vatHistoryOf(book.company);
  const payer = { from: january.from, vatStatus: "payer" };
  assert.equal(openBusiness.schema.safeParse({ ...osvc, periods: [{ ...januaryBase, vatStatus: "payer" }] }).success, false);
  for (const period of [
    payer,
    { ...previous[0], vatStatus: "non-payer" },
    { ...previous[0], vatStatus: "identified-person" },
  ])
    assert.throws(() => updateVatHistory.run(book, { previous, periods: [period] }), {
      code: "invalid-vat-filing-period",
    });
  const quarterly = { ...payer, vatFilingPeriod: "quarterly" };
  const changed = updateVatHistory.run(book, { previous, periods: [quarterly] });
  assert.deepEqual(vatHistoryOf(changed), [quarterly]);
});

test("VAT settings preserve annual choices, reject stale writes and protect invoiced dates", () => {
  const book = create(osvc);
  const previous = vatHistoryOf(book.company);
  const later = { from: "2026-02-01", vatStatus: "non-payer" };
  const change = { previous, periods: [...previous, later] };
  const company = updateVatHistory.run(book, change);
  assert.deepEqual(
    company.periods?.map((p) => p.expenseMethod),
    ["actual", "actual"],
  );
  assert.deepEqual(vatHistoryOf(company), change.periods);
  assert.equal(verifyBook.run({ ...book, company }).invoices, 1);
  assert.throws(() => updateVatHistory.run({ ...book, company }, change), { code: "stale-vat-history" });
  assert.throws(
    () => updateVatHistory.run(book, { previous, periods: [...previous, { ...later, from: service.suppliedOn }] }),
    { code: "invoiced-vat-status" },
  );
  assert.throws(
    () => updateVatHistory.run(book, { previous, periods: [...previous, { ...later, from: january.from }] }),
    { code: "invalid-period" },
  );
  assert.throws(
    () => updateVatHistory.run(book, { previous, periods: [...previous, { ...previous[0], from: later.from }] }),
    { code: "unchanged-vat-status" },
  );
  assert.throws(() => updateVatHistory.run(book, { previous, periods: [{ ...previous[0], regime: "accounting" }] }), {
    code: "invalid-request",
  });
  assert.deepEqual(vatHistoryOf(book.company), previous);
});

test("a newly assigned DIČ does not rewrite earlier non-payer documents", () => {
  const nonpayer = { ...osvc, dic: "", periods: [{ ...januaryBase, vatStatus: "non-payer" as const }] };
  const issued = create(nonpayer, { ...service, rate: null });
  const book = execute(issued, {
    type: "receive",
    data: { ...service, net: "100", supplier: service.buyer, document: "A", rate: null, receivedOn: service.issuedOn },
  });
  const previous = vatHistoryOf(nonpayer);
  const change = {
    previous,
    periods: [...previous, { from: "2026-02-01", vatStatus: "payer", vatFilingPeriod: "monthly" }],
  };
  assert.throws(() => updateVatHistory.run(book, change), { code: "required-text" });
  const company = updateVatHistory.run(book, change, "CZ11111111");
  const after = execute(
    { ...book, company },
    { type: "issue", data: { ...service, number: "2", suppliedOn: "2026-02-01", issuedOn: "2026-02-01" } },
  );
  assert.equal(after.invoices[0].issuer.dic, "");
  assert.equal(after.purchases![0].recipient.dic, "");
  assert.equal(after.invoices[1].issuer.dic, "CZ11111111");
  assert.deepEqual(verifyBook.run(after), { invoices: 2, receipts: 0, purchases: 1 });
  const flat = { ...nonpayer, periods: [{ ...nonpayer.periods[0], expenseMethod: undefined, flatTax: true as const }] };
  assert.throws(() => updateVatHistory.run({ ...book, company: flat }, change, "CZ11111111"), {
    code: "invalid-flat-tax",
  });
});
