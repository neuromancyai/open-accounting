import { documentNumberTaken, sameParty } from "./document.js";
import { minor, czk } from "../entity/money.js";
import { invoiceLineNet } from "../entity/quantity.js";
import { parseContract, requireFact } from "../diagnostics.js";
import { law } from "../statutes/index.js";
import { domesticSaleTax } from "../statutes/2004-235.js";
import { InvoiceDetails, Purchase, type PurchaseLine, type ReceivedInvoice, type SaleRate, type SupplierAmounts } from "../entity/invoice.js";
import type { Book } from "../entity/book.js";
import { resolvePostingPreset, type PostingPreset } from "../entity/postingPreset.js";
import { tradingIdentity } from "./subject.js";
import { invoiceLineRate, invoiceTaxTotal } from "./invoiceTax.js";

const Incoming = Purchase.refine((p) => p.rate === null || !!p.supplier.dic, {
  path: ["supplier", "dic"],
  error: "required-text",
}).refine((p) => p.suppliedOn <= p.issuedOn && p.issuedOn <= p.receivedOn && p.dueOn >= p.issuedOn, {
  path: ["receivedOn"],
  error: "purchase-dates",
});
function lineNet(line: PurchaseLine) {
  const net = invoiceLineNet(minor(line.unitNet), line.quantity);
  requireFact(net > 0n, "positive-amount", "unitNet");
  return net;
}
export function purchaseNet(lines: readonly PurchaseLine[]) {
  return czk(lines.reduce((sum, line) => sum + lineNet(line), 0n));
}
// The supplier's document determines VAT independently of the recipient's VAT status.
export function purchaseTax({ lines, net, rate, suppliedOn }: Pick<Purchase, "lines" | "net" | "rate" | "suppliedOn">) {
  if (!lines) {
    requireFact(rate !== "mixed", "missing-items", "lines");
    return domesticSaleTax.run(rate === null ? "non-payer" : "payer", net, rate, suppliedOn);
  }
  const byRate = new Map<SaleRate, bigint>();
  for (const line of lines) {
    const key = invoiceLineRate(rate, line.rate);
    byRate.set(key, (byRate.get(key) ?? 0n) + lineNet(line));
  }
  const parts = Array.from(byRate, ([key, amount]) =>
    domesticSaleTax.run(key === null ? "non-payer" : "payer", czk(amount), key, suppliedOn),
  );
  const tax = invoiceTaxTotal(rate, parts);
  requireFact(tax.net === czk(minor(net)), "purchase-inconsistent", "net");
  return tax;
}
// Use the supplier's VAT per rate when provided. Keep any difference in the final
// payable separate from both the tax base and the tax charged.
export function purchaseAmounts(calculated: ReceivedInvoice["tax"], { supplierVat, supplierTotal }: SupplierAmounts = {}) {
  let tax = calculated;
  if (supplierVat) {
    const parts = calculated.rate === "mixed" ? calculated.breakdown : [calculated];
    for (const rate of [12, 21] as const) {
      requireFact(supplierVat[rate] === undefined || parts.some((p) => p.rate === rate), "unsupported-rate", "supplierVat");
    }
    tax = invoiceTaxTotal(calculated.rate, parts.map((p) => {
      const vat = p.rate === null ? undefined : supplierVat[p.rate];
      return vat === undefined ? p : { ...p, vat };
    }));
  }
  const total = minor(supplierTotal ?? tax.gross);
  requireFact(total > 0n, "positive-amount", "supplierTotal");
  return { tax, total: czk(total), difference: total - minor(tax.gross) };
}
/** Evidence only. Receiving a document does not establish entitlement to deduct VAT. */
export const receive = {
  id: "cz.purchase.receive",
  sources: [law.document, law.details, law.calculation, law.rate, law.domesticExemption],
  schema: Incoming,
  run(book: Book, data: Purchase, presets: readonly PostingPreset[] = [], previous?: ReceivedInvoice): ReceivedInvoice {
    const recipient = previous?.recipient ?? tradingIdentity(book.company);
    data = parseContract(Incoming, data, "cz.purchase.receive");
    if (data.postingPreset) resolvePostingPreset(presets, data.postingPreset, "received");
    for (const line of data.lines ?? [])
      if (line.postingPreset) resolvePostingPreset(presets, line.postingPreset, "received");
    const { supplier, number, document, description, issuedOn, suppliedOn, receivedOn, dueOn } = data;
    const rows = book.purchases ?? [];
    const { tax, total } = purchaseAmounts(purchaseTax(data), data);
    requireFact(!documentNumberTaken(book, "received", "invoice", data), "duplicate-purchase", "number");
    requireFact(
      !book.supporting?.some(
        (d) => d.direction === "received" && d.document === document && sameParty(d.party, supplier),
      ) && !rows.some((row) => row.document === document && sameParty(row.supplier, supplier)),
      "duplicate-document",
    );
    return {
      id: "purchase/" + number,
      number,
      document,
      recipient,
      ...(data.postingPreset && { postingPreset: data.postingPreset }),
      ...(data.vatClassification && { vatClassification: data.vatClassification }),
      ...(data.lines && { lines: data.lines }),
      ...(data.supplierVat && { supplierVat: data.supplierVat }),
      ...(data.supplierTotal !== undefined && { supplierTotal: total }),
      ...InvoiceDetails.parse(data),
      supplier,
      description,
      issuedOn,
      suppliedOn,
      receivedOn,
      dueOn,
      net: tax.net,
      rate: data.rate,
      tax,
    };
  },
} as const;
