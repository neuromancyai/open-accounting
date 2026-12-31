import { journal } from "./post.js";
import type { Book } from "../entity/book.js";
import { receivables } from "./book.js";
import { invoiceTaxBreakdown, invoiceTotal } from "./invoiceTax.js";
import type { Invoice, ReceivedInvoice } from "../entity/invoice.js";
import { day, requireFact } from "../diagnostics.js";
import { profile } from "../parameters.js";
import { minor, czk } from "../entity/money.js";
import { law } from "../statutes/index.js";
import { incomeBasis, periodAt } from "./subject.js";

// Reviewing a transcription, saving the record and posting it are different events.
// The current book has no signature records for either responsibility in § 11.
export function invoiceProgress(company: Book["company"], invoice: Invoice | ReceivedInvoice) {
  const regime = periodAt(company, invoice.accountingDate ?? invoice.suppliedOn).regime;
  if (regime !== "accounting") return { type: "evidence", regime } as const;
  const entry = "entry" in invoice && invoice.entry?.postedFrom === invoice.id ? invoice.entry : undefined;
  return {
    type: "accounting",
    posting: entry ? { type: "posted", id: entry.id } : { type: "pending" },
    missingConfirmations: ["transaction", "posting"],
  } as const;
}

/** Independent views over the same source IDs up to and including the cut-off.
 * Only sales and incoming bank payments are classified. No inferred purchase deductions.
 */
export const projectBook = {
  id: "cz.book.projections",
  sources: [law.period, law.journal, law.taxRecords, law.individualExpenses, law.vatRecords, law.bank, law.discharge],
  run(book: Book, through: string = profile.through) {
    day(through, "through");
    const period = periodAt(book.company, through);
    const invoices = book.invoices.filter((i) => i.suppliedOn <= through);
    const receipts = book.receipts
      .filter((r) => r.creditedOn <= through)
      .sort((a, b) => a.creditedOn.localeCompare(b.creditedOn));
    const snapshot = { company: book.company, invoices, receipts };
    const unpaidVat = new Map(invoices.map((i) => [i.id, minor(i.tax.vat)]));
    const cash = receipts.map((r) => {
      // VAT-first allocation is application policy. See the compatibility notes in docs/ontology/design.md.
      const balance = unpaidVat.get(r.invoiceId);
      requireFact(balance !== undefined, "unknown-invoice", "invoiceId");
      const paid = minor(r.amount);
      const vat = paid < balance ? paid : balance;
      unpaidVat.set(r.invoiceId, balance - vat);
      return {
        id: r.id,
        invoiceId: r.invoiceId,
        date: r.creditedOn,
        paid: r.amount,
        vat: czk(vat),
        income: czk(paid - vat),
      };
    });
    const claims = receivables
      .run(snapshot, through)
      .filter((r) => r.status !== "paid")
      .map((r) => ({ invoiceId: r.invoice.id, amount: r.remaining }));
    return {
      through,
      journalUse: period.regime === "accounting" ? "accounting" : "internal",
      // Accounting entries follow the accounting date. VAT still follows the supply date.
      entries: journal.run(book)
        .filter((row) => row.entry.date <= through)
        .map((row) => row.entry),
      revenue: book.invoices
        .map((i) => ({ invoiceId: i.id, date: i.accountingDate ?? i.suppliedOn, amount: i.tax.net }))
        .filter((sale) => sale.date <= through),
      outputVat: invoices.flatMap((i) =>
        i.tax.rate === null ? [] : invoiceTaxBreakdown(i).map((part) => ({ invoiceId: i.id, ...part })),
      ),
      cash,
      claims,
      purchases: (book.purchases ?? [])
        .filter((p) => p.receivedOn <= through)
        .map((p) => ({ purchaseId: p.id, amount: invoiceTotal(p) })),
    };
  },
} as const;

/** Evidence for the supported sales only. Never a completed tax base or tax return. */
export const incomeRecords = {
  id: "cz.income.sales-records",
  sources: [law.startingPoint, law.taxRecords, law.individualExpenses, law.flatTax],
  run(book: Book, through: string = profile.through) {
    const basis = incomeBasis.run(book.company);
    const projection = projectBook.run(book, through);
    if (basis === "accrual") return { basis, sales: projection.revenue } as const;
    return { basis, sales: projection.cash, claims: projection.claims } as const;
  },
} as const;
