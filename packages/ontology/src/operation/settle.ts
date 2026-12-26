import { day, parseContract, requireFact } from "../diagnostics.js";
import { law } from "../statutes/index.js";
import { minor, czk } from "../entity/money.js";
import { post } from "./post.js";
import type { Invoice } from "../entity/invoice.js";
import type { Book } from "../entity/book.js";
import { Receipt, type Settlement } from "../entity/payment.js";

export function remainingPrincipal(claim: Invoice["claim"], allocations: readonly Settlement["allocation"][]) {
  const paid = allocations.filter((a) => a.claimId === claim.id).reduce((sum, a) => sum + minor(a.amount), 0n);
  return czk(minor(claim.original) - paid);
}

export function outstanding(book: Book, invoice: Invoice) {
  return remainingPrincipal(
    invoice.claim,
    book.receipts.map((r) => r.allocation),
  );
}

/** Principal-only payments. Reject advances and excess amounts for separate processing. */
export const applyCredit = {
  id: "cz.claim.bank-credit",
  sources: [law.discharge, law.bank],
  run(issuedOn: string, creditedOn: string, outstanding: string, amount: string) {
    day(creditedOn, "creditedOn");
    requireFact(creditedOn >= issuedOn, "advance-not-supported", "creditedOn");
    const value = minor(amount);
    const open = minor(outstanding);
    requireFact(value > 0n && value <= open, "outside-open-amount", "amount");
    return { creditedOn, amount: czk(value), remaining: czk(open - value) };
  },
} as const;

export const settle = {
  id: "cz.bank.allocate",
  sources: [law.document, law.period, law.bank, law.discharge],
  schema: Receipt,
  run(book: Book, receipt: Receipt): Settlement {
    receipt = parseContract(Receipt, receipt, "cz.bank.allocate");
    const { reference, statementOn } = receipt;
    requireFact(!book.receipts.some((r) => r.reference === reference), "duplicate-receipt", "reference");
    const invoice = book.invoices.find((i) => i.id === receipt.invoiceId);
    requireFact(invoice, "unknown-invoice", "invoiceId");
    const { creditedOn, amount } = applyCredit.run(
      invoice.issuedOn,
      receipt.creditedOn,
      outstanding(book, invoice),
      receipt.amount,
    );
    const id = `bank/${reference}`;
    return {
      id,
      reference,
      invoiceId: invoice.id,
      creditedOn,
      statementOn,
      amount,
      allocation: { movementId: id, claimId: invoice.claim.id, amount },
      entry: post.run(id, creditedOn, [
        { accountId: "bank", side: "debit", amount },
        { accountId: "receivable", side: "credit", amount },
      ]),
    };
  },
} as const;
