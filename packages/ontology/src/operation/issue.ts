import { parseContract, requireFact } from "../diagnostics.js";
import { law } from "../statutes/index.js";
import { domesticSaleTax, invoicePayable, supplyTiming } from "../statutes/2004-235.js";
import { minor, czk } from "../entity/money.js";
import { documentRegistration, periodAt, tradingIdentity } from "./subject.js";
import { post } from "./post.js";
import type { Book } from "../entity/book.js";
import type { Line, Account } from "../entity/journal.js";
import { ItemizedSale, SingleSale, Sale, type SaleItem, type Invoice } from "../entity/invoice.js";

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
    requireFact(
      !book.invoices.some((i) => i.number === number) &&
        !book.supporting?.some((d) => d.direction === "issued" && d.number === number),
      "duplicate-invoice",
      "number",
    );
    const { suppliedOn, issuedOn } = sale;
    const { vatStatus } = periodAt(book.company, suppliedOn);
    if (vatStatus === "payer") supplyTiming.run(suppliedOn, issuedOn);
    else requireFact(issuedOn >= suppliedOn, "advance-not-supported", "issuedOn");
    const dueOn = sale.dueOn;
    requireFact(dueOn >= issuedOn, "due-before-issue", "dueOn");
    const { rate, precision = "haler" } = sale;
    const input = "items" in sale ? sale.items : [sale];
    const groups = new Map<SaleItem["kind"], { net: bigint; vat: bigint }>();
    let net = 0n,
      vat = 0n;
    const items = input.map((item) => {
      const kind = item?.kind;
      const quantity = item.quantity;
      requireFact(!("rate" in item) || item.rate === rate, "unsupported-rate");
      const description = item.description;
      const unit = minor(item.unitNet);
      const tax = domesticSaleTax.run(vatStatus, czk(unit * BigInt(quantity)), rate, suppliedOn);
      const group = groups.get(kind) ?? { net: 0n, vat: 0n };
      group.net += minor(tax.net);
      group.vat += minor(tax.vat);
      groups.set(kind, group);
      net += minor(tax.net);
      vat += minor(tax.vat);
      return { kind, quantity, description, unitNet: czk(unit), tax };
    });
    const tax = { ...items[0].tax, net: czk(net), vat: czk(vat), gross: czk(net + vat) };
    const { total, difference } = invoicePayable.run(tax.gross, precision);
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
      ...(sale.variableSymbol !== undefined && { variableSymbol: sale.variableSymbol }),
      ...(sale.bankAccount && { bankAccount: sale.bankAccount }),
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
      entry: post.run(id, suppliedOn, lines),
    };
  },
} as const;
