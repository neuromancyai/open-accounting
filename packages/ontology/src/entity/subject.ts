import { z } from "zod";
import { DateOnly, Dic, ProfileDay } from "./primitive.js";
import { BusinessIdentity } from "./party.js";
import { limits, profile } from "../parameters.js";

export const SubjectKind = z.enum(["company", "osvc"], { error: "invalid-subject" });
export type SubjectKind = z.infer<typeof SubjectKind>;
export const VatStatus = z.enum(["payer", "non-payer", "identified-person"], { error: "invalid-vat-status" });
export type VatStatus = z.infer<typeof VatStatus>;
export const VatFilingPeriod = z.enum(["monthly", "quarterly"], { error: "invalid-vat-filing-period" });
export type VatFilingPeriod = z.infer<typeof VatFilingPeriod>;
export const Regime = z.enum(["accounting", "tax-records", "simple-accounting", "undecided"], {
  error: "invalid-regime",
});
export type AccountingRegime = Exclude<z.infer<typeof Regime>, "undecided">;
export const ExpenseMethod = z.enum(["actual", "percentage"], { error: "invalid-expenses" });
export type ExpenseMethod = z.infer<typeof ExpenseMethod>;
export const Declaration = z.object({
  regime: Regime,
  expenseMethod: ExpenseMethod.optional(),
  flatTax: z.literal(true, { error: "invalid-flat-tax" }).optional(),
});
export type Declaration = z.infer<typeof Declaration>;
const payer = z.object({ vatStatus: z.literal("payer"), vatFilingPeriod: VatFilingPeriod });
const other = z.object({
  vatStatus: VatStatus.exclude(["payer"]),
  vatFilingPeriod: z.never({ error: "invalid-vat-filing-period" }).optional(),
});
const statusError = { error: "invalid-vat-status" };
export const VatSettings = z.discriminatedUnion("vatStatus", [payer, other], statusError);
// The opening state has no known start date. Later changes have an effective day.
// A change can predate the first year of invoicing in this book.
export const VatDay = DateOnly.refine((value) => value <= profile.through, "invalid-period");
const effectiveDate = { from: VatDay.nullable() };
const payerPeriod = payer.extend(effectiveDate);
const otherPeriod = other.extend(effectiveDate);
export const VatPeriod = z.discriminatedUnion("vatStatus", [payerPeriod.strict(), otherPeriod.strict()], statusError);
export type VatPeriod = z.infer<typeof VatPeriod>;
export const SubjectPeriod = z.discriminatedUnion("vatStatus", [
  payerPeriod.extend(Declaration.shape),
  otherPeriod.extend(Declaration.shape),
], statusError);
export type SubjectPeriod = z.infer<typeof SubjectPeriod>;
const vatPeriods = z
  .array(VatPeriod, { error: "missing-period" })
  .min(1, "missing-period")
  .max(limits.periods, "missing-period");
export const VatHistoryChange = z.strictObject({
  previous: vatPeriods,
  periods: vatPeriods,
  dic: Dic.optional(),
  confirmFor: z.union([ProfileDay, z.literal("opening")]).optional(),
});
export type VatHistoryChange = z.infer<typeof VatHistoryChange>;
export const Periods = z
  .array(SubjectPeriod, { error: "missing-period" })
  .min(1, "missing-period")
  .max(limits.periods, "missing-period")
  .readonly();
export const SubjectIdentity = BusinessIdentity.extend({ kind: SubjectKind });
export type SubjectIdentity = z.infer<typeof SubjectIdentity>;
// Only automatically suggested opening states need review. A confirmation
// concerns a particular supply date and says nothing about earlier history.
const VatReview = z.object({
  source: z.enum(["registry", "fallback"]),
  confirmedFor: ProfileDay.optional(),
});
export const Company = BusinessIdentity.extend({
  kind: SubjectKind.optional(),
  periods: Periods.optional(),
  vatReview: VatReview.optional(),
});
export type Company = z.infer<typeof Company>;
export type SubjectSettings = Pick<Company, "kind" | "periods">;
export const NewCompany = SubjectIdentity.extend({ periods: Periods });
export type NewCompany = z.infer<typeof NewCompany>;
