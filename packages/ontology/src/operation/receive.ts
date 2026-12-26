import { sameParty } from "./document.js";
import { minor, czk } from "../entity/money.js";
import { parseContract, requireFact } from "../diagnostics.js";
import { law } from "../statutes/index.js";
import { domesticSaleTax } from "../statutes/2004-235.js";
import { Purchase, type ReceivedInvoice } from "../entity/invoice.js";
import type { Book } from "../entity/book.js";
import { tradingIdentity } from "./subject.js";

const Incoming = Purchase.refine((p) => p.rate === null || !!p.supplier.dic, {
  path: ["supplier", "dic"],
  error: "required-text",
}).refine((p) => p.suppliedOn <= p.issuedOn && p.issuedOn <= p.receivedOn && p.dueOn >= p.issuedOn, {
  path: ["receivedOn"],
  error: "purchase-dates",
});
export function purchaseNet(lines: NonNullable<Purchase["lines"]>) {
  return czk(
    lines.reduce((sum, line) => {
      requireFact(Number.isSafeInteger(line.quantity) && line.quantity > 0, "invalid-quantity", "quantity");
      requireFact(minor(line.unitNet) > 0n, "positive-amount", "unitNet");
      return sum + minor(line.unitNet) * BigInt(line.quantity);
    }, 0n),
  );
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
    if (data.lines) requireFact(purchaseNet(data.lines) === czk(minor(data.net)), "purchase-inconsistent", "net");
    requireFact(
      !rows.some((row) => row.number === number) &&
        !book.supporting?.some((d) => d.direction === "received" && d.number === number),
      "duplicate-purchase",
    );
    requireFact(
      !book.supporting?.some(
        (d) => d.direction === "received" && d.document === document && sameParty(d.party, supplier),
      ) && !rows.some((row) => row.document === document && sameParty(row.supplier, supplier)),
      "duplicate-document",
    );
    // The supplier's document determines VAT on a purchase independently of the recipient.
    const tax = domesticSaleTax.run(data.rate === null ? "non-payer" : "payer", data.net, data.rate, suppliedOn);
    return {
      id: "purchase/" + number,
      number,
      document,
      recipient,
      ...(data.lines && { lines: data.lines }),
      ...(data.variableSymbol !== undefined && { variableSymbol: data.variableSymbol }),
      ...(data.bankAccount && { bankAccount: data.bankAccount }),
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
