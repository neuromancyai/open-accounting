import { day, parseContract, requireFact } from "../diagnostics.js";
import { law } from "../statutes/index.js";
import { minor, czk } from "../entity/money.js";
import { post } from "./post.js";
import type { Invoice } from "../entity/invoice.js";
import type { Book } from "../entity/book.js";
import { Receipt, type Settlement } from "../entity/payment.js";
import { defaultAccounts, type PostingDefaults } from "../entity/postingPreset.js";
import { bankAccountKey, type RegisteredBankAccount } from "../entity/bankAccount.js";
import { creditReceivables } from "./salePostings.js";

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

export function suggestPaymentAccount(
  invoice: Pick<Invoice, "bankAccountId" | "bankAccount">, accounts: readonly RegisteredBankAccount[],
) {
  const key = invoice.bankAccount && bankAccountKey(invoice.bankAccount);
  return accounts.find((a) => a.id === invoice.bankAccountId && (!key || key === bankAccountKey(a.number)))
    ?? accounts.find((a) => key && key === bankAccountKey(a.number))
    ?? accounts.find((a) => a.isDefault)
    ?? (accounts.length === 1 ? accounts[0] : undefined);
}

export const settle = {
  id: "cz.bank.allocate",
  sources: [law.document, law.period, law.bank, law.discharge],
  schema: Receipt,
  run(
    book: Book, receipt: Receipt,
    defaults?: Pick<PostingDefaults, "bank" | "bankAccounts"> & { revision?: number },
    accounts: readonly RegisteredBankAccount[] = [],
  ): Settlement {
    receipt = parseContract(Receipt, receipt, "cz.bank.allocate");
    const { reference, statementOn } = receipt;
    requireFact(!book.receipts.some((r) => r.reference === reference), "duplicate-receipt", "reference");
    const invoice = book.invoices.find((i) => i.id === receipt.invoiceId);
    requireFact(invoice, "unknown-invoice", "invoiceId");
    // A payment needs the actual receivable accounts from the invoice posting.
    requireFact(invoice.entry, "missing-posting-preset", "invoiceId");
    if (receipt.postingDefaultsRevision !== undefined)
      requireFact(receipt.postingDefaultsRevision === defaults?.revision, "posting-defaults-changed");
    const bank = receipt.bankAccountId
      ? accounts.find((a) => a.id === receipt.bankAccountId)
      : suggestPaymentAccount(invoice, accounts);
    requireFact(bank || (!receipt.bankAccountId && !accounts.length), "bank-account-mismatch", "bankAccountId");
    const bankLedgerCode = (bank && defaults?.bankAccounts[bank.id]) ?? defaults?.bank ?? defaultAccounts.bank;
    const { creditedOn, amount } = applyCredit.run(
      invoice.issuedOn,
      receipt.creditedOn,
      outstanding(book, invoice),
      receipt.amount,
    );
    const id = `bank/${reference}`;
    const previous = book.receipts.filter((r) => r.invoiceId === invoice.id).flatMap((r) => r.entry.lines);
    const credits = creditReceivables([...invoice.entry.lines, ...previous], minor(amount));
    requireFact(!credits.some((line) => line.accountCode === bankLedgerCode), "same-posting-account", "bankAccountId");
    return {
      id,
      reference,
      invoiceId: invoice.id,
      ...(bank && { bankAccountId: bank.id, bankAccountSnapshot: { ...bank } }),
      ...(defaults && { bankLedgerCode }),
      creditedOn,
      statementOn,
      amount,
      allocation: { movementId: id, claimId: invoice.claim.id, amount },
      entry: post.run(id, creditedOn, [
        { accountId: "bank", accountCode: bankLedgerCode, side: "debit", amount },
        ...credits,
      ]),
    };
  },
} as const;
