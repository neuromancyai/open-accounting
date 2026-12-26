import { z } from "zod";
import { requireFact, parseContract } from "../diagnostics.js";
import { profile } from "../parameters.js";
import { law } from "../statutes/index.js";
import { journalEntryBalance } from "../statutes/1991-563.js";
import { Line, type Entry } from "../entity/journal.js";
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
      period: profile.from.slice(0, 4),
      currency: profile.currency,
      lines,
    };
  },
} as const;

export const journal = {
  id: "cz.journal.chronological",
  sources: [law.journal],
  run(book: Book) {
    return [...book.invoices, ...book.receipts].sort(
      (a, b) => a.entry.date.localeCompare(b.entry.date) || a.entry.id.localeCompare(b.entry.id, "cs"),
    );
  },
};
