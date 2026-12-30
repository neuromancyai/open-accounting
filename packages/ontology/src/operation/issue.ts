import { parseContract, requireFact } from "../diagnostics.js";
import { law } from "../statutes/index.js";
import { domesticSaleTax, invoicePayable, supplyTiming } from "../statutes/2004-235.js";
import { minor, czk } from "../entity/money.js";
import { documentRegistration, needsVatConfirmation, periodAt, tradingIdentity } from "./subject.js";
import { post } from "./post.js";
import type { VatStatus } from "../entity/subject.js";
import type { Book } from "../entity/book.js";
import type { Line, Account } from "../entity/journal.js";
import { InvoiceDetails, ItemizedSale, SingleSale, Sale, type SaleItem, type SaleRate, type Invoice } from "../entity/invoice.js";
import { invoiceLineRate, invoiceTaxTotal } from "./invoiceTax.js";
import { documentNumberTaken } from "./document.js";

// The editor can price the lines before the buyer and the rest of the header are complete.
export function saleAmounts(
  input: readonly (SaleItem & { rate?: SaleRate })[],
  rate: Sale["rate"],
  suppliedOn: string,
  precision: Sale["precision"],
  vatStatus: VatStatus,
) {
  const items = input.map((item) => {
    const { kind, quantity, description, productCode, unit } = item;
    const lineRate = invoiceLineRate(rate, item.rate);
    requireFact(Number.isSafeInteger(quantity) && quantity > 0, "invalid-quantity", "quantity");
    const price = minor(item.unitNet);
    const tax = domesticSaleTax.run(vatStatus, czk(price * BigInt(quantity)), lineRate, suppliedOn);
    return {
      kind,
      quantity,
      description,
      unitNet: czk(price),
      tax,
      ...(productCode && { productCode }),
      ...(unit && { unit }),
      ...(rate === "mixed" && { rate: lineRate }),
    };
  });
  const tax = invoiceTaxTotal(rate, items.map((item) => item.tax));
  const { total, difference } = invoicePayable.run(tax.gross, precision);
  return { items, tax, total, difference };
}

export const issue = {
  id: "cz.sale.issue",
  sources: [law.document, law.details, law.base, law.domesticExemption, law.business],
  schema: Sale,
  run(book: Book, sale: Sale): Invoice {
    const issuer = tradingIdentity(book.company);
    documentRegistration.run(issuer.registry, issuer.kind);
    sale = parseContract(
      sale && typeof sale === "object" && "items" in sale ? ItemizedSale : SingleSale,
      sale,
      "cz.sale.issue",
    );
    const { buyer, number } = sale;
    requireFact(!documentNumberTaken(book, "issued", "invoice", sale), "duplicate-invoice", "number");
    const { suppliedOn, issuedOn } = sale;
    requireFact(!needsVatConfirmation(book.company, suppliedOn), "vat-confirmation-required");
    const { vatStatus } = periodAt(book.company, suppliedOn);
    if (vatStatus === "payer") supplyTiming.run(suppliedOn, issuedOn);
    else requireFact(issuedOn >= suppliedOn, "advance-not-supported", "issuedOn");
    const dueOn = sale.dueOn;
    requireFact(dueOn >= issuedOn, "due-before-issue", "dueOn");
    const { rate, precision = "haler" } = sale;
    const input = "items" in sale ? sale.items : [sale];
    const { items, tax, total, difference } = saleAmounts(input, rate, suppliedOn, precision, vatStatus);
    const groups = new Map<SaleItem["kind"], { net: bigint; vat: bigint }>();
    for (const { kind, tax } of items) {
      const group = groups.get(kind) ?? { net: 0n, vat: 0n };
      group.net += minor(tax.net);
      group.vat += minor(tax.vat);
      groups.set(kind, group);
    }
    const id = `invoice/${number}`;
    const lines: Line[] = [{ accountId: "receivable", side: "debit", amount: tax.gross }];
    for (const [kind, group] of groups) {
      lines.push({ accountId: kind, side: "credit", amount: czk(group.net) });
      if (group.vat) lines.push({ accountId: "outputVat", side: "credit", amount: czk(group.vat) });
    }
    if (difference) {
      const up = difference > 0n;
      const amount = czk(up ? difference : -difference);
      lines.push(
        { accountId: up ? "receivable" : "roundingLoss", side: "debit", amount },
        { accountId: up ? "roundingGain" : "receivable", side: "credit", amount },
      );
    }
    return {
      id,
      number,
      ...InvoiceDetails.parse(sale),
      buyer,
      issuer,
      suppliedOn,
      issuedOn,
      dueOn,
      items,
      rate,
      tax,
      precision,
      claim: { id: `claim/${number}`, invoiceId: id, original: total },
      entry: post.run(id, sale.accountingDate ?? suppliedOn, lines),
    };
  },
} as const;
