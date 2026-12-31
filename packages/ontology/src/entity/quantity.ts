import { z } from "zod";
import { requireFact } from "../diagnostics.js";

const decimal = /^\d+(?:\.\d{1,6})?$/;
export const InvoiceQuantity = z.number({ error: "invalid-quantity" })
  .positive("invalid-quantity")
  .max(Number.MAX_SAFE_INTEGER, "invalid-quantity")
  .refine((value) => decimal.test(String(value)), "invalid-quantity");

// Keep the existing numeric wire format. Reject inputs that would lose digits in storage.
export const QuantityInput = z.string().transform((text) => {
  const value = text.trim().replace(",", ".").replace(/^0+(?=\d)/, "");
  if (!decimal.test(value)) return NaN;
  const canonical = value.includes(".") ? value.replace(/0+$/, "").replace(/\.$/, "") : value;
  const quantity = Number(canonical);
  return String(quantity) === canonical ? quantity : NaN;
}).pipe(InvoiceQuantity);

/** Multiply in haléře and round the line net half up once, before calculating VAT. */
export function invoiceLineNet(unitPrice: bigint, quantity: number) {
  requireFact(InvoiceQuantity.safeParse(quantity).success, "invalid-quantity", "quantity");
  const [whole, fraction = ""] = String(quantity).split(".");
  const scale = 10n ** BigInt(fraction.length);
  return (unitPrice * BigInt(whole + fraction) + scale / 2n) / scale;
}
