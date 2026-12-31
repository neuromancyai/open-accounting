import { requireFact } from "../diagnostics.js";
import type { Invoice, InvoiceRate, InvoiceTaxPart, ReceivedInvoice, SaleRate } from "../entity/invoice.js";
import { czk, minor } from "../entity/money.js";

/** A missing line rate inherits a single header rate. Null explicitly means no VAT. */
export function invoiceLineRate(header: InvoiceRate, line?: SaleRate): SaleRate {
  if (header === "mixed") {
    requireFact(line != null, "unsupported-rate", "rate");
    return line;
  }
  requireFact(line === undefined || line === header, "unsupported-rate", "rate");
  return header;
}

// Sum the already rounded amounts. Sales round per item, purchases per rate.
export function invoiceTaxTotal(rate: InvoiceRate, parts: InvoiceTaxPart[]): Invoice["tax"] {
  requireFact(parts.length, "missing-items");
  function sum(rows: InvoiceTaxPart[]) {
    const net = rows.reduce((amount, row) => amount + minor(row.net), 0n);
    const vat = rows.reduce((amount, row) => amount + minor(row.vat), 0n);
    return { taxableOn: rows[0].taxableOn, net: czk(net), vat: czk(vat), gross: czk(net + vat) };
  }
  if (rate !== "mixed") return { rate, ...sum(parts) };
  const breakdown = ([12, 21] as const).map((partRate) => {
    const rows = parts.filter((row) => row.rate === partRate);
    requireFact(rows.length, "unsupported-rate", "rate");
    return { rate: partRate, ...sum(rows) };
  });
  return { rate, ...sum(breakdown), breakdown };
}

/** Read the stored VAT amounts, including snapshots saved before mixed rates existed. */
export function invoiceTaxBreakdown({ tax }: Invoice | ReceivedInvoice): InvoiceTaxPart[] {
  return tax.rate === "mixed" ? tax.breakdown : [tax];
}

/** Original payable, including supplier adjustments or the issuer's rounding. */
export function invoiceTotal(invoice: Invoice | ReceivedInvoice) {
  return "claim" in invoice ? invoice.claim.original : invoice.supplierTotal ?? invoice.tax.gross;
}
