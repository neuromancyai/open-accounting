import { requireFact } from "../diagnostics.js";
import type { Book } from "../entity/book.js";
import type { PostingDefaults, PostingPreset } from "../entity/postingPreset.js";
import type { RegisteredBankAccount } from "../entity/bankAccount.js";
import type { Sale, Purchase } from "../entity/invoice.js";
import type { Receipt } from "../entity/payment.js";
import { issue } from "./issue.js";
import { receive } from "./receive.js";
import { settle } from "./settle.js";

import { recordAdvance } from "./advance.js";
import type { AdvanceRequest } from "../entity/advance.js";
import type { SupportingInput } from "../entity/document.js";
import { recordDocument } from "./document.js";
import { issuedRecords } from "./numbering.js";
export type Command =
  | { type: "document"; data: SupportingInput }
  | { type: "advance"; data: AdvanceRequest }
  | { type: "receive"; data: Purchase }
  | { type: "issue"; data: Sale }
  | { type: "settle"; data: Receipt };

// Price and validate a replacement against every other document in the register.
export function bookWithoutInvoice(book: Book, id: string): Book {
  return {
    ...book,
    invoices: book.invoices.filter((invoice) => invoice.id !== id),
    purchases: book.purchases?.filter((invoice) => invoice.id !== id),
    issuedRecordOrder: book.issuedRecordOrder?.filter((source) => source !== id),
  };
}

export function execute(
  book: Book, command: Command, presets?: readonly PostingPreset[],
  settings: { postingDefaults?: PostingDefaults; bankAccounts?: readonly RegisteredBankAccount[] } = {},
): Book {
  function appendIssued(id: string) {
    const order = book.issuedRecordOrder ?? issuedRecords(book).map((record) => record.id);
    return { issuedRecordOrder: [...order, id] };
  }
  if (command?.type === "document") {
    const document = recordDocument.run(book, command.data);
    return {
      ...book,
      supporting: [...(book.supporting ?? []), document],
      ...(document.direction === "issued" && appendIssued(document.id)),
    };
  }
  if (command?.type === "advance") {
    const advance = recordAdvance.run(book, command.data);
    return {
      ...book,
      advances: [...(book.advances ?? []), advance],
      ...(advance.direction === "issued" && appendIssued(advance.id)),
    };
  }
  if (command?.type === "receive")
    return { ...book, purchases: [...(book.purchases ?? []), receive.run(book, command.data, presets)] };
  if (command?.type === "issue") {
    const invoice = issue.run(book, command.data, presets, settings.postingDefaults);
    const mixed = book.issuedRecordOrder || book.supporting?.some((d) => d.direction === "issued")
      || book.advances?.some((d) => d.direction === "issued");
    return {
      ...book,
      invoices: [...book.invoices, invoice],
      ...(mixed && appendIssued(invoice.id)),
    };
  }
  requireFact(command?.type === "settle", "unknown-command");
  return { ...book, receipts: [...book.receipts, settle.run(book, command.data, settings.postingDefaults, settings.bankAccounts)] };
}
