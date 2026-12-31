import type { z } from "zod";
import { requiredText, DateOnly, Ico, Dic } from "./entity/primitive.js";
import { limits } from "./parameters.js";

export const diagnosticCodes = [
  "invalid-dic-prefix",
  "unsupported-dic",
  "invalid-subject",
  "invalid-ico",
  "missing-period",
  "unknown-account",
  "invalid-posting-account",
  "same-posting-account",
  "posting-preset-changed",
  "duplicate-posting-preset",
  "missing-posting-preset",
  "posting-default-conflict",
  "posting-defaults-changed",
  "invalid-ledger-account-type",
  "duplicate-ledger-account",
  "ledger-account-changed",
  "ledger-account-in-use",
  "inactive-ledger-account",
  "invalid-receivable-account",
  "invalid-side",
  "positive-posting",
  "duplicate-invoice",
  "duplicate-advance",
  "invalid-variable-symbol",
  "invalid-constant-symbol",
  "invalid-specific-symbol",
  "advance-inconsistent",
  "invalid-series",
  "duplicate-series",
  "series-template",
  "series-year",
  "series-month",
  "series-type",
  "series-start",
  "series-mismatch",
  "series-changed",
  "invalid-contact-email",
  "invalid-data-box",
  "duplicate-contact",
  "contact-mismatch",
  "invalid-bank-account",
  "duplicate-bank-account",
  "duplicate-default-account",
  "bank-account-mismatch",
  "bank-account-limit",
  "document-link",
  "recognition-pending",
  "recognition-unresolved",
  "evidence-review-required",
  "document-dates",
  "document-inconsistent",
  "document-over-limit",
  "advance-not-supported",
  "due-before-issue",
  "missing-items",
  "unsupported-supply",
  "invalid-quantity",
  "unsupported-rate",
  "duplicate-receipt",
  "unknown-invoice",
  "duplicate-purchase",
  "duplicate-document",
  "purchase-dates",
  "unknown-command",
  "required-text",
  "text-too-long",
  "invalid-date",
  "invalid-czk",
  "negative-czk",
  "unsupported-posting-shape",
  "invalid-term",
  "number-series-exhausted",
  "purchase-inconsistent",
  "invoice-inconsistent",
  "settlement-inconsistent",
  "invalid-period",
  "unchanged-vat-status",
  "invoiced-vat-status",
  "stale-vat-history",
  "vat-confirmation-required",
  "single-vat-status",
  "missing-vat-dic",
  "invalid-vat-status",
  "invalid-vat-filing-period",
  "invalid-regime",
  "invalid-expenses",
  "invalid-flat-tax",
  "regime-transition",
  "declaration-complete",
  "missing-declaration",
  "invalid-accounting-history",
  "unsupported-precision",
  "positive-amount",
  "issue-deadline-review",
  "unsupported-basis",
  "vat-not-applicable",
  "outside-open-amount",
  "out-of-balance",
  "missing-posting-side",
  "invalid-profile",
  "profile-name-too-long",
  "missing-registration",
  "invalid-registration",
  "unconfirmed-subject",
  "registry-mismatch",
  "registry-incomplete",
  "registry-kind",
  "unsupported-subject",
  "inactive-subject",
  "invalid-request",
  "invalid-dependency",
] as const;
export type DiagnosticCode = (typeof diagnosticCodes)[number];
export type Diagnostic = {
  code: DiagnosticCode;
  pointer: string;
  ruleId?: string;
  constraint?: string;
};
const codes: ReadonlySet<string> = new Set(diagnosticCodes);
export function isDiagnosticCode(value: unknown): value is DiagnosticCode {
  return typeof value === "string" && codes.has(value);
}
export function pointer(path: readonly PropertyKey[]) {
  return path.map((k) => "/" + String(k).replaceAll("~", "~0").replaceAll("/", "~1")).join("");
}

const constraints = [Ico, Dic].flatMap((entity) => entity.meta()?.["x-ontology"]?.constraints ?? []);
export function constraintFor(code: string) {
  return constraints.find((constraint) => constraint.code === code);
}

type RuleContext = string | ((path: readonly PropertyKey[]) => string | undefined);
/** Project only public diagnostics. Do not send Zod input data or library messages across HTTP. */
export function diagnostics(error: z.ZodError, fallbackRule?: RuleContext): Diagnostic[] {
  return error.issues.map((issue) => {
    const ruleId =
      issue.code === "custom" && typeof issue.params?.ruleId === "string"
        ? issue.params.ruleId
        : typeof fallbackRule === "function"
          ? fallbackRule(issue.path)
          : fallbackRule;
    const code = isDiagnosticCode(issue.message) ? issue.message : "invalid-request";
    const constraint = constraintFor(code);
    return {
      code,
      pointer: pointer(issue.path),
      ...(ruleId && { ruleId }),
      ...(constraint && { constraint: constraint.id }),
    };
  });
}

export class ContractError extends Error {
  constructor(
    readonly code: DiagnosticCode,
    readonly field?: string,
    readonly issues: Diagnostic[] = [{ code, pointer: field ? pointer([field]) : "" }],
    readonly malformed = false,
  ) {
    super(code);
  }
}

export function parseContract<S extends z.ZodType>(schema: S, input: unknown, ruleId?: RuleContext): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const issues = diagnostics(result.error, ruleId);
  const first = result.error.issues[0];
  const field = first.path.at(-1);
  throw new ContractError(
    issues[0].code,
    field === undefined ? undefined : String(field),
    issues,
    result.error.issues.some((i) => i.code === "invalid_type"),
  );
}

export function requireFact(condition: unknown, code: DiagnosticCode, field?: string): asserts condition {
  if (!condition) throw new ContractError(code, field);
}

export function field(value: unknown, key: string, max: number = limits.text) {
  const result = requiredText(max).safeParse(value);
  if (!result.success) throw new ContractError(diagnostics(result.error)[0].code, key);
  return result.data;
}

export function report(ctx: z.core.ParsePayload, code: DiagnosticCode, path: (string | number)[], ruleId: string) {
  ctx.issues.push({ code: "custom", input: ctx.value, path, message: code, params: { ruleId }, continue: true });
}

export function day(value: string, key: string) {
  const result = DateOnly.safeParse(value);
  if (!result.success) throw new ContractError("invalid-date", key);
  return result.data;
}
