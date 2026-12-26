import { z } from "zod";
import { ProfileDay } from "./primitive.js";
import { BusinessIdentity } from "./party.js";
import { limits } from "../parameters.js";

export const SubjectKind = z.enum(["company", "osvc"], { error: "invalid-subject" });
export type SubjectKind = z.infer<typeof SubjectKind>;
export const VatStatus = z.enum(["payer", "non-payer", "identified-person"], { error: "invalid-vat-status" });
export type VatStatus = z.infer<typeof VatStatus>;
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
export const SubjectPeriod = Declaration.extend({ from: ProfileDay, vatStatus: VatStatus });
export type SubjectPeriod = z.infer<typeof SubjectPeriod>;
export const VatPeriod = SubjectPeriod.pick({ from: true, vatStatus: true }).strict();
export type VatPeriod = z.infer<typeof VatPeriod>;
const vatPeriods = z
  .array(VatPeriod, { error: "missing-period" })
  .min(1, "missing-period")
  .max(limits.periods, "missing-period");
export const VatHistoryChange = z.strictObject({ previous: vatPeriods, periods: vatPeriods });
export type VatHistoryChange = z.infer<typeof VatHistoryChange>;
export const Periods = z
  .array(SubjectPeriod, { error: "missing-period" })
  .min(1, "missing-period")
  .max(limits.periods, "missing-period")
  .readonly();
export const SubjectIdentity = BusinessIdentity.extend({ kind: SubjectKind });
export type SubjectIdentity = z.infer<typeof SubjectIdentity>;
export const Company = BusinessIdentity.extend({ kind: SubjectKind.optional(), periods: Periods.optional() });
export type Company = z.infer<typeof Company>;
export type SubjectSettings = Pick<Company, "kind" | "periods">;
export const NewCompany = SubjectIdentity.extend({ periods: Periods });
export type NewCompany = z.infer<typeof NewCompany>;
