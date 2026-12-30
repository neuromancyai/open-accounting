import { z } from "zod";
import type { CompanyLookup, RegistrySuggestion } from "./ares.js";
import {
  ContractError,
  openBusiness,
  SubjectIdentity,
  Declaration,
  type DiagnosticCode,
} from "@open-accounting/ontology";

// Account names are a Cloud policy, separate from a business's registered name.
const name = z
  .string({ error: (issue) => (issue.input == null ? "required-text" : "invalid-profile") })
  .trim()
  .normalize("NFC")
  .overwrite((value) => value.replace(/\p{Zs}+/gu, " "))
  .min(1, { error: "required-text", abort: true })
  .max(80, { error: "profile-name-too-long", abort: true })
  .regex(/^\p{L}[\p{L}\p{M}]*(?:[ '’\u2010\u2011-]\p{L}[\p{L}\p{M}]*)*$/u, "invalid-profile");

export const UserProfile = z.object({ firstName: name, lastName: name });
export type UserProfile = z.output<typeof UserProfile>;
// The wizard only collects the annual declaration. Older clients explicitly
// selected an opening VAT status and can still submit that single period.
export const InitialSubject = SubjectIdentity.extend({ declaration: Declaration });
export type InitialSubject = z.infer<typeof InitialSubject>;
const declaredSubject = openBusiness.schema.refine((c) => c.periods.length === 1, {
  path: ["periods"],
  error: "single-vat-status",
});
export const SubjectInput = z.union([InitialSubject, declaredSubject]);
// All accounts use Free while Personal and Enterprise are previews. Older clients omit the plan.
export const SignUpPlan = z.literal("free", { error: "invalid-request" });
export const Onboarding = z.object({
  profile: UserProfile,
  company: SubjectInput.optional(),
  plan: SignUpPlan.optional(),
});
export type Onboarding = z.output<typeof Onboarding>;

export type IdentityField = "name" | "ico" | "seat" | "dic";
export type IdentityErrors = Partial<Record<IdentityField, DiagnosticCode>>;

// The webapp uses the selected suggestion. Cloud always supplies a freshly
// fetched record. ARES itself is an onboarding policy, not an accounting rule.
export function identityErrors(identity: SubjectIdentity, record: RegistrySuggestion): IdentityErrors {
  const errors: IdentityErrors = {};
  for (const key of ["name", "ico", "seat", "dic"] as const) {
    const expected = record[key] ?? "";
    const value = identity[key].trim();
    if (!expected && (key !== "dic" || value)) errors[key] = "registry-incomplete";
    else if (value !== expected) errors[key] = "registry-mismatch";
  }
  if (record.inactive) errors.ico = "inactive-subject";
  else if (record.kind === "unsupported") errors.ico = "unsupported-subject";
  else if (record.kind !== identity.kind) errors.ico = "registry-kind";
  return errors;
}

export async function confirmedCompany<T extends SubjectIdentity>(company: T, lookup: CompanyLookup, prefix: "" | "/company") {
  const record = await lookup(company.ico);
  const problems = Object.entries(identityErrors(company, record)).map(([field, code]) => ({
    code,
    pointer: prefix + "/" + field,
  }));
  if (problems.length) throw new ContractError(problems[0].code, undefined, problems);
  // Never take registry declarations from the creation request.
  return { ...company, registry: record.registry };
}
