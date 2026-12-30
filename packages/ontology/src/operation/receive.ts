import { documentNumberTaken, sameParty } from "./document.js";
import { minor, czk } from "../entity/money.js";
import { parseContract, requireFact } from "../diagnostics.js";
import { law } from "../statutes/index.js";
import { domesticSaleTax } from "../statutes/2004-235.js";
import { InvoiceDetails, Purchase, type PurchaseLine, type ReceivedInvoice, type SaleRate } from "../entity/invoice.js";
import type { Book } from "../entity/book.js";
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
  requireFact(Number.isSafeInteger(line.quantity) && line.quantity > 0, "invalid-quantity", "quantity");
  const price = minor(line.unitNet);
  requireFact(price > 0n, "positive-amount", "unitNet");
  return price * BigInt(line.quantity);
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
/** Evidence only. Receiving a document does not establish entitlement to deduct VAT. */
export const receive = {
  id: "cz.purchase.receive",
  sources: [law.document, law.details, law.calculation, law.rate, law.domesticExemption],
  schema: Incoming,
  run(book: Book, data: Purchase): ReceivedInvoice {
    const recipient = tradingIdentity(book.company);
    data = parseContract(Incoming, data, "cz.purchase.receive");
    const { supplier, number, document, description, issuedOn, suppliedOn, receivedOn, dueOn } = data;
    const rows = book.purchases ?? [];
    const tax = purchaseTax(data);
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
      ...(data.lines && { lines: data.lines }),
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
