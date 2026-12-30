import { nextNumber } from "./numbering.js";
import { day, field, requireFact } from "../diagnostics.js";
import { law } from "../statutes/index.js";
import { czk, minor } from "../entity/money.js";
import { issue } from "./issue.js";
import { receive } from "./receive.js";
import { settle, remainingPrincipal } from "./settle.js";
import { periodAt, registerCompany } from "./subject.js";
import { Book } from "../entity/book.js";
import type { Account, Entry } from "../entity/journal.js";
import type { Invoice, SaleItem, ReceivedInvoice } from "../entity/invoice.js";
import type { Settlement } from "../entity/payment.js";

import { recordAdvance } from "./advance.js";
import type { Advance } from "../entity/advance.js";
import type { SupportingDocument } from "../entity/document.js";
import { recordDocument } from "./document.js";
export type PaymentStatus = "paid" | "late" | "partial" | "unpaid";
export type Receivable = {
  invoice: Invoice;
  receipts: readonly Settlement[];
  remaining: string;
  status: PaymentStatus;
};

/** The supplied date is a comparison date for currently recorded open items, not a historical snapshot. */
export const receivables = {
  id: "cz.claim.open-items",
  sources: [law.discharge, law.bank, law.overdue],
  run(book: Book, today: string): Receivable[] {
    day(today, "today", false);
    const byInvoice = new Map<string, Settlement[]>();
    for (const receipt of book.receipts) {
      const group = byInvoice.get(receipt.invoiceId) ?? [];
      group.push(receipt);
      byInvoice.set(receipt.invoiceId, group);
    }
    return book.invoices.map((invoice) => {
      const receipts = byInvoice.get(invoice.id) ?? [];
      const remaining = remainingPrincipal(
        invoice.claim,
        receipts.map((r) => r.allocation),
      );
      const left = minor(remaining);
      const status = !left
        ? "paid"
        : invoice.dueOn < today
          ? "late"
          : left < minor(invoice.claim.original)
            ? "partial"
            : "unpaid";
      return { invoice, receipts, remaining, status };
    });
  },
} as const;

export const totals = {
  id: "cz.claim.totals",
  sources: [law.discharge, law.document],
  run(rows: readonly Receivable[]) {
    let invoiced = 0n,
      open = 0n;
    for (const { invoice, remaining } of rows) {
      invoiced += minor(invoice.claim.original);
      open += minor(remaining);
    }
    return { invoiced: czk(invoiced), open: czk(open), paid: czk(invoiced - open) };
  },
} as const;

/** Pair each debit with its following credit split. Refuse ambiguous shapes instead of guessing. */
export const postingPairs = {
  id: "cz.journal.pairs",
  sources: [law.doubleEntry, law.journal, law.accounts],
  run(entry: Entry, accounts: Readonly<Record<Account, string>>) {
    const rows: { debit: string; credit: string; amount: string }[] = [];
    let debit = "",
      remaining = 0n;
    for (const line of entry.lines) {
      const code = field(accounts[line.accountId], "accountId");
      const amount = minor(line.amount);
      requireFact(amount > 0n, "positive-posting");
      if (line.side === "debit") {
        requireFact(remaining === 0n, "unsupported-posting-shape");
        debit = code;
        remaining = amount;
      } else {
        requireFact(line.side === "credit" && remaining >= amount, "unsupported-posting-shape");
        rows.push({ debit, credit: code, amount: line.amount });
        remaining -= amount;
      }
    }
    requireFact(rows.length && !remaining, "unsupported-posting-shape");
    return rows;
  },
} as const;

/** Number series and terms are caller-supplied business choices. */
export function invoiceDates(issuedOn: string, termDays: number) {
  day(issuedOn, "issuedOn");
  requireFact(Number.isSafeInteger(termDays) && termDays >= 0 && termDays <= 36500, "invalid-term");
  const dueOn = new Date(Date.parse(issuedOn) + termDays * 86400000).toISOString().slice(0, 10);
  return { issuedOn, suppliedOn: issuedOn, dueOn };
}
export function invoiceDefaults(numbers: readonly string[], issuedOn: string, series: string, termDays: number) {
  return { ...invoiceDates(issuedOn, termDays), number: nextNumber(numbers, field(series, "series", 35)) };
}

// Compare the canonical fields recursively so JSON property order and extra storage metadata do not matter.
function agrees(expected: unknown, actual: unknown): boolean {
  if (expected === actual) return true;
  if (!expected || !actual || typeof expected !== "object" || typeof actual !== "object") return false;
  if (Array.isArray(expected))
    return (
      Array.isArray(actual) &&
      expected.length === actual.length &&
      expected.every((value, i) => agrees(value, actual[i]))
    );
  return Object.entries(expected).every(([key, value]) => agrees(value, (actual as Record<string, unknown>)[key]));
}

/** Rebuild derived facts from persisted inputs. A consistency check cannot establish input authenticity. */
export const verifyBook = {
  id: "cz.book.verify",
  schema: Book,
  sources: [law.doubleEntry, law.document, law.posting, law.discharge],
  run(book: Book) {
    const company = registerCompany.run(book.company);
    const invoices: Invoice[] = [],
      receipts: Settlement[] = [];
    const purchases: ReceivedInvoice[] = [];
    const advances: Advance[] = [];
    const supporting: SupportingDocument[] = [];
    const rebuilt = { company, invoices, receipts, purchases, advances, supporting };
    // Registration is an editable source fact. Replay each document with the
    // wording in effect when it was saved, preserving its original snapshot.
    const atRegistration = (registry: Book["company"]["registry"]) => ({
      ...rebuilt,
      // Replaying an existing document validates the historical tax calculation.
      // A pending confirmation only applies to new issues.
      company: { ...company, registry, vatReview: undefined },
    });
    for (const request of book.advances ?? []) {
      const expected = recordAdvance.run(atRegistration(request.company?.registry), request);
      if (request.company?.dic === "") expected.company.dic = "";
      requireFact(
        agrees(expected, request) && !("tax" in request || "entry" in request || "claim" in request),
        "advance-inconsistent",
        request.id,
      );
      advances.push(expected);
    }
    for (const purchase of book.purchases ?? []) {
      const expected = receive.run(atRegistration(purchase.recipient?.registry), purchase);
      // A non-payer can acquire a DIČ after saving the original recipient snapshot.
      if (purchase.recipient?.dic === "") expected.recipient.dic = "";
      requireFact(agrees(expected, purchase), "purchase-inconsistent", purchase.id);
      purchases.push(expected);
    }
    for (const invoice of book.invoices) {
      const expected = issue.run(atRegistration(invoice.issuer?.registry), invoice);
      if (invoice.issuer?.dic === "" && periodAt(company, invoice.suppliedOn).vatStatus === "non-payer")
        expected.issuer.dic = "";
      requireFact(agrees(expected, { precision: "haler", ...invoice }), "invoice-inconsistent", invoice.id);
      invoices.push(expected);
    }
    for (const row of book.supporting ?? []) {
      const expected = recordDocument.run(atRegistration(row.company?.registry), row);
      if (row.company?.dic === "") expected.company.dic = "";
      requireFact(agrees(expected, row), "document-inconsistent", row.id);
      supporting.push(expected);
    }
    for (const receipt of book.receipts) {
      const expected = settle.run(rebuilt, receipt);
      requireFact(agrees(expected, receipt), "settlement-inconsistent", receipt.id);
      receipts.push(expected);
    }
    return { invoices: invoices.length, receipts: receipts.length, purchases: purchases.length };
  },
} as const;

/** Read legacy single-item snapshots without recomputing historical tax or postings. */
export function readInvoice(snapshot: Invoice | (Omit<Invoice, "items"> & SaleItem)): Invoice {
  if ("items" in snapshot) return snapshot;
  const { kind, description, quantity, unitNet, tax } = snapshot;
  requireFact(tax.rate !== "mixed", "invoice-inconsistent", snapshot.id);
  return { ...snapshot, items: [{ kind, description, quantity, unitNet, tax }] };
}
