import { JournalEntry, type PostingLine } from "../entity/journal.js";
import { report, requireFact } from "../diagnostics.js";
import { provisions } from "../legislation.js";
import { minor } from "../entity/money.js";

const section = provisions("1991-563", "Zákon o účetnictví", { validFrom: "1991-12-31", effectiveFrom: "1992-01-01" });

export const accounting = {
  units: section(
    "1(2)",
    null,
    "Tuzemské obchodní společnosti a podnikající fyzické osoby",
    "partial",
    "0.2.0",
    "Vycházíme z údajů zadaných uživatelem.",
  ),
  simple: section(
    "1f",
    null,
    "Podmínky vedení jednoduchého účetnictví u stávajících organizací",
    "partial",
    "0.2.0",
    "Chybí vznik, přechody a stanovení hodnot majetku a příjmů.",
  ),
  duty: section(
    "4(1)–(7)",
    null,
    "Povinnost vést účetnictví a minimální doba vedení u OSVČ",
    "partial",
    "0.2.0",
    "Obrat, zvláštní povinnosti a přechod mezi režimy vyžadují kontrolu.",
  ),
  doubleEntry: section(
    "2(1)",
    "Předmět účetnictví",
    "Podvojné účtování",
    "partial",
    "0.1.0",
    "Chybí další účetní případy a režimy.",
  ),
  period: section(
    "3(1)",
    null,
    "Přiřazení běžných prodejů a úhrad k období, do kterého patří",
    "partial",
    "0.1.0",
    "Chybí časové rozlišení, úpravy a mimořádná období.",
  ),
  evidenceBasis: section(
    "6(2)",
    null,
    "Oddělení podkladů k posouzení od účetních zápisů",
    "partial",
    "0.2.0",
    "Přijetí ani kontrola podkladu nevytváří zápis. Úplnou průkaznost záznamů neposuzujeme.",
  ),
  quality: section("8", null, "Úplnost, průkaznost a dohledatelnost účetních záznamů"),
  document: section(
    "11",
    "Účetní doklady",
    "Identifikace dokladu, účastníci, částka a data vydaných a přijatých dokladů",
    "partial",
    "0.1.0",
    "Chybí podpisové záznamy a podklady k bankovním výpisům.",
  ),
  posting: section(
    "12",
    "Účetní zápisy",
    "Vazba účetního zápisu na doklad",
    "partial",
    "0.1.0",
    "Chybí schvalování zápisů a kontrola lhůt.",
  ),
  journal: section(
    "13(1)",
    "Účetní knihy",
    "Účetní deník v časovém pořadí",
    "partial",
    "0.1.0",
    "Chybí hlavní kniha a pomocné knihy.",
  ),
  chart: section(
    "14",
    "Směrná účtová osnova a účtový rozvrh",
    "Přiřazení účtů hlavní knihy",
    "partial",
    "0.1.0",
    "Chybí správa účtového rozvrhu pro jednotlivé účetní jednotky.",
  ),
  close: section("17", "Otevírání a uzavírání účetních knih", "Otevření a uzavření knih za účetní období"),
  statements: section("18", "Účetní závěrka", "Sestavení výkazů a přílohy"),
  publish: section("21a", "Způsoby zveřejňování", "Zveřejňování účetní závěrky"),
  currency: section("24a", "Měna účetnictví", "Volba a změna měny účetnictví"),
  stocktake: section("29", null, "Inventarizace majetku a závazků"),
  retention: section("31", null, "Lhůty pro úschovu účetních záznamů"),
  signatures: section("33a(4)", "Průkaznost účetního záznamu", "Identifikace odpovědných osob"),
  corrections: section(
    "35",
    "Opravy a ostatní ustanovení o účetních záznamech",
    "Historie změn včetně odpovědné osoby, času a původního stavu",
    "partial",
    "0.2.0",
    "Evidence revizí nenahrazuje opravné účetní záznamy ani podpisy.",
  ),
} as const;

/** Evaluates the minimum duration only. Other obligations can still prevent an exit. */
export const minimumAccountingDuration = {
  id: "cz.accounting.individual-duration",
  sources: [accounting.units, accounting.duty],
  run(consecutivePeriods: number, ceasedActivity: boolean) {
    requireFact(
      Number.isSafeInteger(consecutivePeriods) && consecutivePeriods >= 0 && typeof ceasedActivity === "boolean",
      "invalid-accounting-history",
    );
    return ceasedActivity || consecutivePeriods >= 5;
  },
} as const;

/** § 1f(1) test. Inputs are already adjusted under (4) and (5). */
export const simpleAccountingCriteria = {
  id: "cz.accounting.simple-criteria",
  sources: [accounting.simple],
  run(facts: {
    form: "association" | "trade-union" | "employers-organisation" | "religious-body" | "hunting-community" | "other";
    vatPayer: boolean;
    lastClosedIncome: string;
    assets: string;
  }) {
    const ceiling = minor("3000000");
    return (
      ["association", "trade-union", "employers-organisation", "religious-body", "hunting-community"].includes(
        facts.form,
      ) &&
      facts.vatPayer === false &&
      minor(facts.lastClosedIncome) <= ceiling &&
      minor(facts.assets) <= ceiling
    );
  },
} as const;

export type JournalEntryBalanceResult = {
  readonly debitTotal: bigint;
  readonly creditTotal: bigint;
} & (
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly code: "missing-posting-side" | "out-of-balance";
    }
);

/** A journal entry must have postings on both sides, with equal totals. */
export const journalEntryBalance = {
  id: "journal-entry.balance",
  sources: [accounting.doubleEntry],
  kind: "invariant",
  schema: JournalEntry.check((ctx) => {
    const result = journalEntryBalance.check(ctx.value);
    if (!result.ok) report(ctx, result.code, ["postings"], journalEntryBalance.id);
  }),
  check(entry: JournalEntry): JournalEntryBalanceResult {
    const postingSides = new Set<PostingLine["side"]>();
    let debitTotal = 0n;
    let creditTotal = 0n;

    for (const posting of entry.postings) {
      postingSides.add(posting.side);
      if (posting.side === "debit") {
        debitTotal += posting.amountInMinorUnits;
      } else {
        creditTotal += posting.amountInMinorUnits;
      }
    }

    if (postingSides.size < 2) {
      return { ok: false, code: "missing-posting-side", debitTotal, creditTotal };
    }
    if (debitTotal !== creditTotal) {
      return { ok: false, code: "out-of-balance", debitTotal, creditTotal };
    }
    return { ok: true, debitTotal, creditTotal };
  },
} as const;
