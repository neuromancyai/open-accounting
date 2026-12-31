import { parseContract, requireFact } from "../diagnostics.js";
import { law } from "../statutes/index.js";
import { domesticSaleTax, invoicePayable, supplyTiming } from "../statutes/2004-235.js";
import { minor, czk } from "../entity/money.js";
import { invoiceLineNet } from "../entity/quantity.js";
import { documentRegistration, needsVatConfirmation, periodAt, tradingIdentity } from "./subject.js";
import { post } from "./post.js";
import type { VatStatus } from "../entity/subject.js";
import type { Book } from "../entity/book.js";
import type { InvoicePostingAccounts, PostingDefaults, PostingPreset } from "../entity/postingPreset.js";
import { salePostings } from "./salePostings.js";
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
    const price = minor(item.unitNet);
    const tax = domesticSaleTax.run(vatStatus, czk(invoiceLineNet(price, quantity)), lineRate, suppliedOn);
    return {
      ...(kind && { kind }),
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
  run(
    book: Book, sale: Sale, presets: readonly PostingPreset[] = [],
    accounts?: PostingDefaults, previous?: Invoice,
  ): Invoice {
    // Keep VAT and rounding accounts already used on this invoice. Use the
    // current defaults for any new rate or rounding direction.
    const posting = previous?.postingAccounts ? { ...accounts, ...previous.postingAccounts } : accounts;
    const invoice = buildInvoice(book, sale, presets, posting);
    if (previous) {
      // Editing an invoice must not rewrite our historical registration. A
      // newly acquired DIČ is needed if the supply moves into a VAT period.
      invoice.issuer = { ...previous.issuer };
      if (!invoice.issuer.dic && periodAt(book.company, invoice.suppliedOn).vatStatus !== "non-payer")
        invoice.issuer.dic = book.company.dic;
    }
    return invoice;
  },
} as const;

// Only verification can replay legacy sales that predate explicit preset selection.
export function rebuildInvoice(book: Book, invoice: Invoice, presets: readonly PostingPreset[]) {
  return buildInvoice(book, invoice, presets, invoice.postingAccounts, !!invoice.entry);
}

function buildInvoice(
  book: Book, sale: Sale, presets: readonly PostingPreset[],
  accounts?: PostingDefaults | InvoicePostingAccounts, historical = false,
): Invoice {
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
  const overrides = "items" in sale ? sale.items : undefined;
  const { items: priced, tax, total, difference } = saleAmounts(
    "items" in sale ? sale.items : [sale], rate, suppliedOn, precision, vatStatus,
  );
  const items = priced.map((item, index) => {
    const { postingPreset, vatClassification } = overrides?.[index] ?? {};
    return {
      ...item,
      ...(postingPreset && { postingPreset }),
      ...(vatClassification && { vatClassification }),
    };
  });
  const id = `invoice/${number}`;
  const posting = salePostings(items, difference, sale.postingPreset, presets, accounts, historical);
  if (posting && sale.postingDefaultsRevision !== undefined)
    requireFact(accounts && "revision" in accounts && accounts.revision === sale.postingDefaultsRevision, "posting-defaults-changed");
  return {
    id,
    number,
    ...InvoiceDetails.parse(sale),
    ...(sale.vatClassification && { vatClassification: sale.vatClassification }),
    ...(sale.postingPreset && { postingPreset: sale.postingPreset }),
    ...(posting?.postingAccounts && { postingAccounts: posting.postingAccounts }),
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
    ...(posting && { entry: post.run(id, sale.accountingDate ?? suppliedOn, posting.lines) }),
  };
}
