import { z } from "zod";
import { EvidenceAction, type EvidenceState } from "./evidence.js";
import { Sale, Purchase } from "./invoice.js";
import { SupportingInput } from "./document.js";
import { Receipt } from "./payment.js";
import { AdvanceRequest } from "./advance.js";
import { ContactInput, type Contact } from "./party.js";
import type { RegisteredBankAccount } from "./bankAccount.js";
import type { Book } from "./book.js";
import type { PostingDefaults, PostingPreset } from "./postingPreset.js";
import type { NumberSeries } from "../operation/numbering.js";
import { requiredText } from "./primitive.js";

const Id = z.uuid();
export const WorkCommand = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("contact"), data: ContactInput, id: Id.optional() }),
  z.strictObject({ type: z.literal("evidence"), data: EvidenceAction }),
  z.strictObject({ type: z.literal("issue"), data: Sale, supplyId: Id.optional(), evidenceId: Id.optional() }),
  z.strictObject({ type: z.literal("receive"), data: Purchase, supplyId: Id.optional(), evidenceId: Id.optional() }),
  z.strictObject({ type: z.literal("advance"), data: AdvanceRequest, evidenceId: Id.optional() }),
  z.strictObject({ type: z.literal("document"), data: SupportingInput, evidenceId: Id.optional() }),
  z.strictObject({ type: z.literal("settle"), data: Receipt }),
]);
export type WorkCommand = z.infer<typeof WorkCommand>;
export const WorkOperation = z.strictObject({
  id: Id,
  command: WorkCommand,
  dependsOn: z.array(Id).max(64).optional(),
  reason: requiredText(1000).optional(),
  confidence: z.number().min(0).max(1).optional(),
});
export type WorkOperation = z.infer<typeof WorkOperation>;
export const ChangeSet = z.strictObject({
  title: requiredText(160),
  sources: z.array(Id).max(64),
  operations: z.array(WorkOperation).max(64),
});
export type ChangeSet = z.infer<typeof ChangeSet>;
export type WorkState = {
  book: Book;
  contacts: Contact[];
  evidence: EvidenceState;
  bankAccounts?: readonly RegisteredBankAccount[];
  series?: NumberSeries;
  postingPresets?: readonly PostingPreset[];
  postingDefaults?: PostingDefaults;
};
export type Effect = {
  operation: string;
  kind: string;
  target: string;
  before: unknown;
  after: unknown;
  inputs?: unknown;
};
export type Preview = { sources: unknown[]; effects: Effect[] };
