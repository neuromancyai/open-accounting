import { z } from "zod";
import { Amount, DateOnly, ProfileDay, requiredText } from "./primitive.js";
import { Company } from "./subject.js";
import { Party } from "./party.js";
import { DocumentBankAccount, DocumentReference, Rate } from "./invoice.js";

export const Direction = z.enum(["issued", "received"]);
export type Direction = z.infer<typeof Direction>;
export const DocumentKind = z.enum(["invoice", "advance", "receipt", "other", "advance-tax", "final", "correction"]);
export type DocumentKind = z.infer<typeof DocumentKind>;
const Common = z.object({
  direction: Direction,
  number: requiredText(40),
  document: requiredText(64).optional(),
  party: Party,
  issuedOn: ProfileDay,
  receivedOn: ProfileDay.optional(),
  dueOn: DateOnly.optional(),
  description: requiredText(300),
  variableSymbol: DocumentReference.optional(),
  bankAccount: DocumentBankAccount.optional(),
});
const TaxDocument = Common.extend({ taxableOn: ProfileDay, rate: Rate, net: Amount });
export const SupportingInput = z.discriminatedUnion("kind", [
  Common.extend({ kind: z.enum(["receipt", "other"]), direction: z.literal("received"), amount: Amount }),
  TaxDocument.extend({ kind: z.literal("advance-tax"), originalId: requiredText(100) }),
  TaxDocument.extend({
    kind: z.literal("final"),
    advanceIds: z.array(requiredText(100)).min(1, "document-link").max(50),
  }),
  TaxDocument.extend({
    kind: z.literal("correction"),
    originalId: requiredText(100),
    change: z.enum(["increase", "decrease"]),
  }),
]);
export type SupportingInput = z.infer<typeof SupportingInput>;
const Signed = z.string().regex(/^-?\d+\.\d\d$/);
export const SupportingDocument = SupportingInput.and(
  z.object({
    id: z.string(),
    company: Company,
    total: Signed,
    referenceNumbers: z.array(z.string()),
    difference: z.object({ base: Signed, vat: Signed }).optional(),
  }),
);
export type SupportingDocument = z.infer<typeof SupportingDocument>;
