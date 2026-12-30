import { z } from "zod";
import { Company } from "./subject.js";
import { Invoice, ReceivedInvoice } from "./invoice.js";
import { Settlement } from "./payment.js";
import { Advance } from "./advance.js";
import { SupportingDocument } from "./document.js";
export const Book = z.object({
  company: Company,
  purchases: z.array(ReceivedInvoice).readonly().optional(),
  supporting: z.array(SupportingDocument).readonly().optional(),
  advances: z.array(Advance).readonly().optional(),
  invoices: z.array(Invoice).readonly(),
  // Preserve save order across invoices, advances and supporting documents.
  issuedRecordOrder: z.array(z.string()).readonly().optional(),
  receipts: z.array(Settlement).readonly(),
});
export type Book = z.infer<typeof Book>;
