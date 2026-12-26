import { requireFact } from "../diagnostics.js";
import type { Book } from "../entity/book.js";
import type { Sale, Purchase } from "../entity/invoice.js";
import type { Receipt } from "../entity/payment.js";
import { issue } from "./issue.js";
import { receive } from "./receive.js";
import { settle } from "./settle.js";

import { recordAdvance } from "./advance.js";
import type { AdvanceRequest } from "../entity/advance.js";
import type { SupportingInput } from "../entity/document.js";
import { recordDocument } from "./document.js";
export type Command =
  | { type: "document"; data: SupportingInput }
  | { type: "advance"; data: AdvanceRequest }
  | { type: "receive"; data: Purchase }
  | { type: "issue"; data: Sale }
  | { type: "settle"; data: Receipt };
export function execute(book: Book, command: Command): Book {
  if (command?.type === "document")
    return { ...book, supporting: [...(book.supporting ?? []), recordDocument.run(book, command.data)] };
  if (command?.type === "advance")
    return { ...book, advances: [...(book.advances ?? []), recordAdvance.run(book, command.data)] };
  if (command?.type === "receive")
    return { ...book, purchases: [...(book.purchases ?? []), receive.run(book, command.data)] };
  if (command?.type === "issue") return { ...book, invoices: [...book.invoices, issue.run(book, command.data)] };
  requireFact(command?.type === "settle", "unknown-command");
  return { ...book, receipts: [...book.receipts, settle.run(book, command.data)] };
}
