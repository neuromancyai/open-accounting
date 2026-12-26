import { z } from "zod";
import { parseContract, requireFact } from "../diagnostics.js";
import type { Book } from "../entity/book.js";
import { law } from "../statutes/index.js";
import { profile } from "../parameters.js";

export const registers = ["invoice", "issuedAdvance", "purchase", "receivedAdvance"] as const;
export type Register = (typeof registers)[number];
// The 5-digit counter and allowed prefix alphabet are application policy.
const Series = z.object({
  prefix: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_/-]{1,35}$/, "invalid-series"),
  first: z.number().int("invalid-series").min(1, "invalid-series").max(99999, "invalid-series"),
});
export const NumberSeries = z
  .object({ invoice: Series, issuedAdvance: Series, purchase: Series, receivedAdvance: Series })
  .refine(
    (values) => new Set(registers.map((key) => values[key].prefix.toUpperCase())).size === registers.length,
    "duplicate-series",
  );
export type NumberSeries = z.infer<typeof NumberSeries>;
export function defaultSeries(): NumberSeries {
  const series = (code: string) => ({ prefix: profile.from.slice(2, 4) + code, first: 1 });
  return { invoice: series("01"), purchase: series("11"), issuedAdvance: series("08"), receivedAdvance: series("18") };
}
export function nextNumber(numbers: readonly string[], prefix: string, first = 1) {
  const last = numbers.reduce((max, number) => {
    const suffix = number.slice(prefix.length);
    return number.slice(0, prefix.length).toUpperCase() === prefix.toUpperCase() && /^\d{5}$/.test(suffix)
      ? Math.max(max, Number(suffix))
      : max;
  }, first - 1);
  requireFact(last < 99999, "number-series-exhausted");
  return prefix + String(last + 1).padStart(5, "0");
}
export const suggestNumber = {
  id: "cz.document.number",
  sources: [law.document, law.details],
  schema: NumberSeries,
  run(book: Book, register: Register, input: NumberSeries) {
    const { prefix, first } = parseContract(NumberSeries, input, "cz.document.number")[register];
    const rows =
      register === "invoice"
        ? book.invoices
        : register === "purchase"
          ? (book.purchases ?? [])
          : (book.advances ?? []).filter((r) => r.direction + "Advance" === register);
    return nextNumber(
      [
        ...rows.map((r) => r.number),
        ...(book.supporting ?? [])
          .filter((d) => register === (d.direction === "issued" ? "invoice" : "purchase"))
          .map((d) => d.number),
      ],
      prefix,
      first,
    );
  },
} as const;
