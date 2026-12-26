import { z } from "zod";
import { requiredText, ProfileDay, DateOnly, Amount } from "./primitive.js";
import { Entry } from "./journal.js";

export const Receipt = z.object({
  reference: requiredText(64),
  invoiceId: z.string({ error: "unknown-invoice" }),
  creditedOn: ProfileDay,
  statementOn: DateOnly.optional(),
  amount: Amount,
});
export type Receipt = z.infer<typeof Receipt>;
export const Settlement = Receipt.extend({
  id: z.string(),
  allocation: z.object({ movementId: z.string(), claimId: z.string(), amount: Amount }),
  entry: Entry,
});
export type Settlement = z.infer<typeof Settlement>;
