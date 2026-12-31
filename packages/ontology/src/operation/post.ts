import { z } from "zod";
import { field, requireFact, parseContract } from "../diagnostics.js";
import { profile } from "../parameters.js";
import { law } from "../statutes/index.js";
import { journalEntryBalance } from "../statutes/1991-563.js";
import { chart, Line, type Entry } from "../entity/journal.js";
import type { Invoice } from "../entity/invoice.js";
import type { Settlement } from "../entity/payment.js";
import { ProfileDay } from "../entity/primitive.js";
import type { Book } from "../entity/book.js";
import { minor } from "../entity/money.js";

const Posting = z.object({ source: z.string(), date: ProfileDay, lines: z.array(Line) });
export const post = {
  id: "cz.journal.post",
  sources: [law.period, law.posting, law.chart, law.groups, law.accounts, law.doubleEntry],
  schema: Posting,
  run(source: string, date: string, lines: Line[]): Entry {
    parseContract(Posting, { source, date, lines }, "cz.journal.post");
    for (const line of lines) requireFact(minor(line.amount) > 0n, "positive-posting");
    const result = journalEntryBalance.check({
      accountingCurrency: profile.currency,
      postings: lines.map((line) => ({ ...line, amountInMinorUnits: minor(line.amount) })),
    });
    if (!result.ok) requireFact(false, result.code);
    return {
      id: `entry/${source}`,
      postedFrom: source,
      date,
      period: date.slice(0, 4),
      currency: profile.currency,
      lines,
    };
  },
} as const;

// Preserve the historical mapping for lines saved before postings stored explicit codes.
export function legacyPostingAccounts(record: Invoice | Settlement) {
  return {
    receivable: "311000",
    service: "602000",
    goods: "604000",
    bank: "221001",
    roundingGain: "648000",
    roundingLoss: "548000",
    outputVat: "rate" in record && record.rate === "mixed"
      ? chart.outputVat
      : "rate" in record && record.rate === 12 ? "343012" : "343021",
  };
}

export function ledgerAccountCode(line: Line, legacy: Readonly<Record<keyof typeof chart, string>>) {
  return field(line.accountCode ?? (line.accountId === "revenue" ? undefined : legacy[line.accountId]), "accountId");
}

export function postedLedgerAccountCodes(records: Iterable<Invoice | Settlement>) {
  const codes = new Set<string>();
  for (const record of records) {
    if (!record.entry) continue;
    const legacy = legacyPostingAccounts(record);
    for (const line of record.entry.lines) codes.add(ledgerAccountCode(line, legacy));
  }
  return codes;
}

export const journal = {
  id: "cz.journal.chronological",
  sources: [law.journal],
  run(book: Book) {
    const posted = book.invoices.filter((invoice): invoice is Invoice & { entry: Entry } => !!invoice.entry);
    return [...posted, ...book.receipts].sort(
      (a, b) => a.entry.date.localeCompare(b.entry.date) || a.entry.id.localeCompare(b.entry.id, "cs"),
    );
  },
};
