import { z } from "zod";
import { Amount, DateOnly, Ico, requiredText } from "./primitive.js";
import { DocumentKind } from "./document.js";

const Id = z.uuid();
export const Artifact = z.strictObject({
  id: Id,
  name: requiredText(128),
  size: z.int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
export type Artifact = z.infer<typeof Artifact>;

export const EvidenceKind = z.enum([
  "unknown",
  "order",
  "order-confirmation",
  "delivery-note",
  ...DocumentKind.options,
]);
export type EvidenceKind = z.infer<typeof EvidenceKind>;
export const observationLineLimit = 100;
// Transcription is fallible. Even dates and identifiers are observations here.
const observed = z.string().max(200, "text-too-long").optional();
export const Observation = z.strictObject({
  kind: EvidenceKind,
  number: observed,
  date: observed,
  amount: observed,
  seller: observed,
  buyer: observed,
  issuer: observed,
  recipient: observed,
  note: z.string().max(4000, "text-too-long").optional(),
  sellerName: observed,
  buyerName: observed,
  sellerVatId: observed,
  buyerVatId: observed,
  issuerVatId: observed,
  recipientVatId: observed,
  currency: observed,
  dueOn: observed,
  taxableOn: observed,
  variableSymbol: observed,
  constantSymbol: observed,
  specificSymbol: observed,
  bankAccount: observed,
  orderReference: observed,
  customerCode: observed,
  shippingAddress: observed,
  paymentTerms: observed,
  deliveryTerms: observed,
  shippingMethod: observed,
  weight: observed,
  subtotal: observed,
  freight: observed,
  tax: observed,
  lines: z
    .array(
      z.strictObject({
        description: requiredText(200),
        productCode: observed,
        quantity: observed,
        unit: observed,
        unitNet: observed,
        rate: observed,
        amount: observed,
      }),
    )
    .max(observationLineLimit, "document-over-limit")
    .optional(),
});
export type Observation = z.infer<typeof Observation>;
export const BusinessLine = z.strictObject({
  description: requiredText(160),
  quantity: z.int().min(1, "invalid-quantity").max(1000000000, "invalid-quantity"),
  unitNet: Amount,
  kind: z.enum(["goods", "service"]),
  from: z.strictObject({ id: Id, line: z.int().nonnegative() }).optional(),
});
export type BusinessLine = z.infer<typeof BusinessLine>;
const Terms = {
  number: requiredText(64),
  date: DateOnly,
  seller: Ico,
  buyer: Ico,
  lines: z.array(BusinessLine).min(1, "missing-items").max(100),
};
export const Order = z.strictObject({ kind: z.literal("order"), ...Terms });
export const Delivery = z.strictObject({ kind: z.literal("delivery"), ...Terms });
export const Supply = z.strictObject({ kind: z.literal("supply"), ...Terms });
export type Order = z.infer<typeof Order>;
export type Delivery = z.infer<typeof Delivery>;
export type Supply = z.infer<typeof Supply>;
export const BusinessEvent = z.discriminatedUnion("kind", [Order, Delivery, Supply]);
export type BusinessEvent = z.infer<typeof BusinessEvent>;
export type Activity = BusinessEvent & { id: string };
const Target = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("activity"), id: Id }),
  z.strictObject({ type: z.literal("record"), id: requiredText(100) }),
]);
export type EvidenceTarget = z.infer<typeof Target>;
const Files = z.array(Id).max(100);
const Format = z.enum(["order", "order-confirmation", "delivery-note"]);
// Two reads of up to 100 lines can align into more rows before the user resolves omissions.
const alignedLineLimit = observationLineLimit * 2;
const LineIndex = z.int().min(0).max(alignedLineLimit - 1);
export const EvidenceAction = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("capture"), data: Observation, files: Files }),
  z.strictObject({ type: z.literal("revise"), document: Id, data: Observation, files: Files }),
  // A correction records only the fields that changed. An explicit empty string clears a value.
  z.strictObject({
    type: z.literal("correct"),
    document: Id,
    changes: Observation.omit({ lines: true }).partial(),
    // Both index lists refer to the document before this correction. New rows follow all surviving rows.
    lineChanges: z
      .array(
        z.strictObject({
          index: LineIndex,
          changes: Observation.shape.lines.unwrap().element.partial(),
        }),
      )
      .max(observationLineLimit)
      .optional(),
    removedLines: z.array(LineIndex).max(alignedLineLimit).optional(),
    addedLines: Observation.shape.lines,
    files: Files,
  }),
  z.strictObject({ type: z.literal("review"), document: Id, status: z.enum(["pending", "reviewed", "archived"]) }),
  z.strictObject({ type: z.literal("register"), event: BusinessEvent, document: Id.optional() }),
  z.strictObject({
    type: z.literal("generate"),
    activity: Id,
    format: Format,
    number: requiredText(64),
    date: DateOnly,
  }),
  z.strictObject({ type: z.literal("link"), document: Id, target: Target }),
  z.strictObject({ type: z.literal("unlink"), document: Id, target: Target }),
  z.strictObject({ type: z.literal("propose"), document: Id, target: Target, reason: requiredText(500) }),
  z.strictObject({ type: z.literal("decide"), proposal: Id, accept: z.boolean() }),
]);
export type EvidenceAction = z.infer<typeof EvidenceAction>;
// Only Cloud can supply storage metadata and the authenticated author.
export type EvidenceEntry = {
  id: string;
  actor: string;
  at: number;
  action:
    | EvidenceAction
    | { type: "upload"; file: Artifact; record?: string; origin?: "backfill" }
    | { type: "invoice"; supply: string; record: string };
};
export type EvidenceDocument = {
  id: string;
  data: Observation;
  /** Disputed fields in the original aligned transcription, supplied after history replay. */
  unresolved?: string[];
  files: string[];
  status: "pending" | "reviewed" | "archived";
  links: EvidenceTarget[];
  generatedFrom?: string;
  /** Original file attached directly to a received accounting record. */
  attachedFile?: string;
  /** Filing context survives a correction to the kind observed on the scan. */
  attachedTo?: string;
};
export type Proposal = {
  id: string;
  document: string;
  target: EvidenceTarget;
  reason: string;
  status: "pending" | "accepted" | "rejected" | "superseded";
};
export type EvidenceState = {
  /** Transient processing locks, applied after replay. */
  pendingFiles?: string[];
  artifacts: Artifact[];
  documents: EvidenceDocument[];
  activities: Activity[];
  proposals: Proposal[];
  history: EvidenceEntry[];
};
export function emptyEvidence(): EvidenceState {
  return { artifacts: [], documents: [], activities: [], proposals: [], history: [] };
}
