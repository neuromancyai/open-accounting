import { z } from "zod";
import { requiredText, ProfileDay, DateOnly, Amount } from "./primitive.js";
import { Entry } from "./journal.js";
import { RegisteredBankAccount } from "./bankAccount.js";
import { PostingAccount } from "./postingPreset.js";

export const Receipt = z.object({
  reference: requiredText(64),
  invoiceId: z.string({ error: "unknown-invoice" }),
  bankAccountId: z.uuid().optional(),
  postingDefaultsRevision: z.int().positive().optional(),
  creditedOn: ProfileDay,
  statementOn: DateOnly.optional(),
  amount: Amount,
});
export type Receipt = z.infer<typeof Receipt>;
export const Settlement = Receipt.extend({
  id: z.string(),
  bankAccountSnapshot: RegisteredBankAccount.optional(),
  bankLedgerCode: PostingAccount.optional(),
  allocation: z.object({ movementId: z.string(), claimId: z.string(), amount: Amount }),
  entry: Entry,
});
export type Settlement = z.infer<typeof Settlement>;
