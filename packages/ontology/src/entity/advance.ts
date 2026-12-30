import { z } from "zod";
import { Party } from "./party.js";
import { RegisteredBankAccount } from "./bankAccount.js";
import { Company } from "./subject.js";
import { DocumentBankAccount, NumberSeriesReference, NumberSeriesSnapshot } from "./invoice.js";
import { requiredText, Amount, ProfileDay, DateOnly } from "./primitive.js";

const Request = NumberSeriesReference.extend({
  number: requiredText(40),
  party: Party,
  issuedOn: ProfileDay,
  dueOn: DateOnly,
  description: requiredText(300),
  amount: Amount,
  bankAccount: DocumentBankAccount.optional(),
  bankAccountId: z.uuid().optional(),
  variableSymbol: z.string().regex(/^\d{0,10}$/, "invalid-variable-symbol"),
});
export const AdvanceRequest = z.discriminatedUnion("direction", [
  Request.extend({ direction: z.literal("issued") }),
  Request.extend({ direction: z.literal("received"), document: requiredText(64), receivedOn: ProfileDay }),
]);
export type AdvanceRequest = z.infer<typeof AdvanceRequest>;
export const Advance = AdvanceRequest.and(
  NumberSeriesSnapshot.extend({ id: z.string(), company: Company, bankAccountSnapshot: RegisteredBankAccount.optional() }),
);
export type Advance = z.infer<typeof Advance>;
