import { z } from "zod";
import { day, parseContract, requireFact, report } from "../diagnostics.js";
import type { Book } from "../entity/book.js";
import { Registration } from "../entity/party.js";
import { profile } from "../parameters.js";
import { law } from "../statutes/index.js";
import {
  Company,
  NewCompany,
  Declaration,
  SubjectKind,
  SubjectIdentity,
  type SubjectSettings,
  type SubjectPeriod,
  type VatStatus,
  VatHistoryChange,
  type VatPeriod,
} from "../entity/subject.js";

export type IncomeBasis = "flat-tax-records" | "income-and-claims" | "accrual" | "tax-records";

export const businessRegimes = {
  company: ["accounting"],
  osvc: ["tax-records", "accounting", "undecided"],
} as const satisfies Record<SubjectKind, readonly Declaration["regime"][]>;

/** Shared by incomplete wizard drafts and the final registration contract.
 * The DIČ requirement assumes registration has already been completed.
 */
export const declarationRequirements = {
  id: "cz.business.requirements",
  sources: [
    law.taxId,
    law.registerPayer,
    law.registerIdentified,
    law.identified,
    law.individualExpenses,
    law.flatTax,
    law.flatTaxVat,
  ],
  run(kind: SubjectKind, regime: Declaration["regime"] | undefined, statuses: readonly VatStatus[]) {
    const expenses = kind === "osvc" && (regime === "tax-records" || regime === "accounting");
    return {
      expenses,
      allowFlatTax: expenses && statuses.length > 0 && !statuses.includes("payer"),
      requireDic: statuses.some((status) => status === "payer" || status === "identified-person"),
    };
  },
} as const;

/** § 435(1) OZ. An unresolved registration can wait until the first outgoing document. */
export const documentRegistration = {
  id: "cz.business.registration",
  sources: [law.business],
  schema: Registration,
  run(value: Company["registry"], kind?: SubjectKind) {
    requireFact(value, "missing-registration", "registry");
    if (typeof value === "string") return value;
    const record = parseContract(Registration, value, "cz.business.registration");
    requireFact(kind !== "company" || record.type === "commercial", "invalid-registration", "registry");
    switch (record.type) {
      case "trade":
        return "Podnikatel je zapsán v živnostenském rejstříku";
      case "commercial":
        return `Obchodní rejstřík · ${record.court}, oddíl ${record.section}, vložka ${record.entry}`;
      case "other":
        return record.description;
    }
  },
} as const;

// Documents freeze the trading identity. Annual declarations are kept once, on the subject.
export function tradingIdentity(company: Company) {
  const { periods, ...identity } = registerCompany.run(company);
  return identity;
}

const periodRule = "cz.business.periods";
type History = Pick<NewCompany, "kind" | "periods">;

function checkDates(ctx: z.core.ParsePayload, periods: readonly VatPeriod[]) {
  periods.forEach((p, index) => {
    if (index ? p.from <= periods[index - 1].from : p.from !== profile.from)
      report(ctx, "invalid-period", ["periods", index, "from"], periodRule);
  });
}

// Ordering and one annual regime are constraints of this calendar-year profile.
function checkHistory(ctx: z.core.ParsePayload<History>) {
  const { kind, periods } = ctx.value;
  const first = periods[0];
  if (!first) return;
  checkDates(ctx, periods);
  const allowed: readonly string[] = businessRegimes[kind];
  periods.forEach((p, index) => {
    const at = (field: keyof SubjectPeriod) => ["periods", index, field];
    if (!allowed.includes(p.regime)) report(ctx, "invalid-regime", at("regime"), periodRule);
    for (const key of ["regime", "expenseMethod", "flatTax"] as const) {
      if (p[key] !== first[key]) report(ctx, "regime-transition", at(key), periodRule);
    }
  });
  const rules = declarationRequirements.run(
    kind,
    first.regime,
    periods.map((p) => p.vatStatus),
  );
  if (!rules.expenses && (first.expenseMethod || first.flatTax))
    report(ctx, "invalid-expenses", ["periods", 0, first.expenseMethod ? "expenseMethod" : "flatTax"], periodRule);
  if (first.flatTax && (first.expenseMethod || !rules.allowFlatTax))
    report(ctx, "invalid-flat-tax", ["periods", 0, "flatTax"], periodRule);
}

const History = NewCompany.pick({ kind: true, periods: true }).check(checkHistory);
export const businessPeriods = {
  id: periodRule,
  sources: [
    law.units,
    law.simple,
    law.duty,
    law.period,
    law.individualExpenses,
    law.taxRecords,
    law.flatTax,
    law.flatTaxVat,
    law.identified,
  ],
  schema: History,
  run(kind: SubjectKind, periods: readonly SubjectPeriod[]): SubjectPeriod[] {
    return [...parseContract(History, { kind, periods }, periodRule).periods];
  },
} as const;

export const identifySubject = {
  id: "cz.unit.identity",
  sources: [law.business, law.taxId],
  schema: SubjectIdentity,
} as const;

function checkRegistration(ctx: z.core.ParsePayload<Company>) {
  const { kind = "company", periods, dic } = ctx.value;
  // Legacy snapshots without periods use the historical VAT payer default.
  const rules = declarationRequirements.run(kind, periods?.[0]?.regime, periods?.map((p) => p.vatStatus) ?? ["payer"]);
  if (rules.requireDic && !dic) report(ctx, "required-text", ["dic"], declarationRequirements.id);
}

const registered = Company.check((ctx) => {
  const { kind = "company", periods } = ctx.value;
  if (periods) checkHistory({ ...ctx, value: { kind, periods } });
  checkRegistration(ctx);
});
export const registerCompany = {
  id: "cz.unit.identify",
  sources: [law.business, law.taxId, law.details, law.registerPayer, law.registerIdentified],
  schema: registered,
  run(data: Company): Company {
    const identity = parseContract(registered, data, "cz.unit.identify");
    return { ...identity, kind: identity.kind ?? "company" };
  },
} as const;

const opening = NewCompany.check(checkHistory, checkRegistration);
export const openBusiness = {
  id: "cz.business.open",
  sources: [law.units, law.business, law.duty, law.taxId, law.registerPayer, law.registerIdentified, law.taxRecords],
  schema: opening,
  run(data: NewCompany): NewCompany {
    return parseContract(opening, data, "cz.business.open");
  },
} as const;

/** Only pre-0.2 snapshots lack periods. New subjects must declare their settings. */
export function periodsOf(subject: SubjectSettings): readonly SubjectPeriod[] {
  return subject.periods === undefined
    ? [{ from: profile.from, regime: "accounting", vatStatus: "payer" }]
    : businessPeriods.run(subject.kind ?? "company", subject.periods);
}

function effectivePeriod<T extends VatPeriod>(periods: readonly T[], date: string) {
  return periods.reduce((current, p) => (p.from <= date ? p : current));
}

export function periodAt(subject: SubjectSettings, date: string) {
  day(date, "date");
  return effectivePeriod(periodsOf(subject), date);
}

export function vatHistoryOf(subject: SubjectSettings): VatPeriod[] {
  return periodsOf(subject).map(({ from, vatStatus }) => ({ from, vatStatus }));
}

const vatHistoryRule = "cz.business.vat-history";
const changes = VatHistoryChange.check((ctx) => {
  const { periods } = ctx.value;
  checkDates(ctx, periods);
  periods.forEach((p, index) => {
    if (index && p.vatStatus === periods[index - 1].vatStatus)
      report(ctx, "unchanged-vat-status", ["periods", index, "vatStatus"], vatHistoryRule);
  });
});

/** A declared change takes effect on its first day. Reclassifying an invoiced supply
 * requires a correction workflow outside this profile. Annual choices stay untouched.
 */
export const updateVatHistory = {
  id: vatHistoryRule,
  sources: [
    law.registerPayer,
    law.registerIdentified,
    law.identified,
    law.taxPoint,
    law.supply,
    law.vatRecords,
    law.details,
  ],
  schema: changes,
  run(book: Book, raw: unknown, confirmedDic?: string): Company {
    const { previous, periods } = parseContract(changes, raw, vatHistoryRule);
    const current = periodsOf(book.company);
    requireFact(
      previous.length === current.length &&
        previous.every((p, i) => p.from === current[i].from && p.vatStatus === current[i].vatStatus),
      "stale-vat-history",
    );
    for (const invoice of book.invoices) {
      requireFact(
        effectivePeriod(current, invoice.suppliedOn).vatStatus ===
          effectivePeriod(periods, invoice.suppliedOn).vatStatus,
        "invoiced-vat-status",
      );
    }
    for (const doc of book.supporting ?? []) {
      if (doc.direction === "issued" && "taxableOn" in doc)
        requireFact(effectivePeriod(periods, doc.taxableOn).vatStatus === "payer", "invoiced-vat-status");
    }
    const { regime, expenseMethod, flatTax } = current[0];
    const next = periods.map((p) => ({ ...p, regime, expenseMethod, flatTax }));
    return registerCompany.run({ ...book.company, dic: book.company.dic || confirmedDic || "", periods: next });
  },
} as const;

export function needsDeclaration(subject: SubjectSettings) {
  const p = periodsOf(subject)[0];
  return subject.kind === "osvc" && !p.expenseMethod && !p.flatTax;
}

/** Completing an existing year's missing facts never changes VAT history or converts books. */
export const completeDeclaration = {
  id: "cz.business.complete",
  sources: [law.duty, law.individualExpenses, law.flatTax, law.flatTaxVat, law.taxRecords],
  schema: Declaration,
  run(subject: SubjectSettings, raw: unknown): SubjectPeriod[] {
    const input = parseContract(Declaration, raw, "cz.business.complete");
    requireFact(needsDeclaration(subject), "declaration-complete");
    const previous = periodsOf(subject);
    requireFact(
      input &&
        input.regime !== "undecided" &&
        (previous[0].regime === "undecided" || previous[0].regime === input.regime),
      "regime-transition",
    );
    requireFact(previous[0].regime === "undecided" || input.expenseMethod || input.flatTax, "missing-declaration");
    return businessPeriods.run(
      "osvc",
      previous.map(({ from, vatStatus }) => ({
        from,
        vatStatus,
        regime: input.regime,
        expenseMethod: input.expenseMethod,
        flatTax: input.flatTax,
      })),
    );
  },
} as const;

/** Select the records required for income-tax work. No tax calculation or filing. */
export const incomeBasis = {
  id: "cz.income.sales-basis",
  sources: [law.period, law.startingPoint, law.individualExpenses, law.taxRecords, law.flatTax],
  run(subject: SubjectSettings): IncomeBasis {
    const p = periodsOf(subject)[0];
    requireFact(!needsDeclaration(subject), "missing-declaration");
    if (p.flatTax) return "flat-tax-records";
    if (p.expenseMethod === "percentage") return "income-and-claims";
    return p.regime === "accounting" ? "accrual" : "tax-records";
  },
} as const;
