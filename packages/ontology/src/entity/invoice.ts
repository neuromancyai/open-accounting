import { z } from "zod";
import { requiredText, DateOnly, ProfileDay, Amount } from "./primitive.js";
import { InvoiceQuantity } from "./quantity.js";
import { Party } from "./party.js";
import { RegisteredBankAccount } from "./bankAccount.js";
import { Company } from "./subject.js";
import { Entry } from "./journal.js";
import { InvoicePostingAccounts, PostingPresetRef } from "./postingPreset.js";
import { law } from "../statutes/index.js";

export const Rate = z.literal([12, 21], { error: "unsupported-rate" });
export type Rate = z.infer<typeof Rate>;
export const SaleRate = Rate.nullable();
export type SaleRate = z.infer<typeof SaleRate>;
export const InvoiceRate = z.union([SaleRate, z.literal("mixed")], { error: "unsupported-rate" });
export type InvoiceRate = z.infer<typeof InvoiceRate>;
export const issuedVatClassifications = ["UD", "UDA4", "UDA5", "UN"] as const;
export const receivedVatClassifications = ["PD", "PDB2", "PDzjed", "PN"] as const;
const IssuedVatClassification = z.enum(issuedVatClassifications);
const ReceivedVatClassification = z.enum(receivedVatClassifications);
export type VatClassification = z.infer<typeof IssuedVatClassification> | z.infer<typeof ReceivedVatClassification>;

export function effectiveVatClassification(
  invoice: { vatClassification?: VatClassification },
  item: { vatClassification?: VatClassification },
) {
  return item.vatClassification ?? invoice.vatClassification;
}

export const PaymentMethod = z.enum(["transfer", "cash", "card", "other"]);
export type PaymentMethod = z.infer<typeof PaymentMethod>;
const Tax = z.object({ taxableOn: ProfileDay.nullable(), rate: SaleRate, net: Amount, vat: Amount, gross: Amount });
export type InvoiceTaxPart = z.infer<typeof Tax>;
const InvoiceTax = z.union([Tax, Tax.extend({ rate: z.literal("mixed"), breakdown: z.array(Tax).length(2) })]);
export const DocumentReference = z.string().regex(/^\d{0,10}$/, "invalid-variable-symbol");
export const ConstantSymbol = z.string().regex(/^\d{1,4}$/, "invalid-constant-symbol");
export const SpecificSymbol = z.string().regex(/^\d{1,10}$/, "invalid-specific-symbol");
export const DocumentBankAccount = requiredText(64).meta({
  title: "Číslo účtu / IBAN",
  "x-ontology": {
    id: "cz.document.bank-account",
    kind: "entity",
    definition: "Volitelný údaj o účtu pro úhradu uvedený na dokladu. Vlastníka účtu neověřujeme.",
    sources: [law.document, law.details],
  },
});
// Commands may identify the version they saw. Only the server assigns a consumed counter.
export const NumberSeriesReference = z.object({
  numberSeriesId: requiredText(64).optional(),
  numberSeriesVersion: z.int().positive().optional(),
});
export const NumberSeriesSnapshot = z.object({ sequenceNumber: z.int().nonnegative().optional() });
export const InvoiceDetails = NumberSeriesReference.extend({
  variableSymbol: DocumentReference.optional(),
  constantSymbol: ConstantSymbol.optional(),
  specificSymbol: SpecificSymbol.optional(),
  bankAccount: DocumentBankAccount.optional(),
  bankAccountId: z.uuid().optional(),
  paymentMethod: PaymentMethod.optional(),
  accountingDate: ProfileDay.optional(),
  vatControlStatementDate: ProfileDay.optional(),
  note: requiredText(2000).optional(),
});
const Header = InvoiceDetails.extend({
  postingPreset: PostingPresetRef.optional(),
  number: requiredText(40),
  suppliedOn: ProfileDay,
  issuedOn: ProfileDay,
  dueOn: DateOnly,
  rate: InvoiceRate,
});
const SaleHeader = Header.extend({
  buyer: Party,
  vatClassification: IssuedVatClassification.optional(),
  postingDefaultsRevision: z.int().positive().optional(),
  precision: z.enum(["haler", "koruna"], { error: "unsupported-precision" }).optional(),
});
export const SaleItem = z.object(
  {
    description: requiredText(300),
    productCode: requiredText(64).optional(),
    unit: requiredText(16).optional(),
    // Supplied by some linked orders and by older invoices.
    kind: z.enum(["goods", "service"], { error: "unsupported-supply" }).optional(),
    quantity: InvoiceQuantity,
    unitNet: Amount,
  },
  { error: "unsupported-supply" },
);
export type SaleItem = z.infer<typeof SaleItem>;
// The historical single-line command remains valid. An explicit items list always takes precedence.
export const SingleSale = SaleHeader.extend({ ...SaleItem.shape, rate: SaleRate });
const Item = SaleItem.extend({
  rate: SaleRate.optional(),
  postingPreset: PostingPresetRef.optional(),
  vatClassification: IssuedVatClassification.optional(),
});
export const ItemizedSale = SaleHeader.extend({
  items: z.array(Item, { error: "missing-items" }).min(1, "missing-items"),
});
export const Sale = z.union([ItemizedSale, SingleSale.extend({ items: z.never().optional() })]);
export type Sale = z.infer<typeof SingleSale> | z.infer<typeof ItemizedSale>;
export const Invoice = SaleHeader.extend({
  ...NumberSeriesSnapshot.shape,
  revision: z.int().positive().optional(),
  postingAccounts: InvoicePostingAccounts.optional(),
  bankAccountSnapshot: RegisteredBankAccount.optional(),
  items: z.array(Item.extend({ tax: Tax })),
  id: z.string(),
  issuer: Company,
  tax: InvoiceTax,
  claim: z.object({ id: z.string(), invoiceId: z.string(), original: Amount }),
  // An issued invoice can be awaiting posting until every item has a preset.
  entry: Entry.optional(),
});
export type Invoice = z.infer<typeof Invoice>;

export const PurchaseLine = Item.omit({ kind: true }).extend({
  vatClassification: ReceivedVatClassification.optional(),
});
export type PurchaseLine = z.infer<typeof PurchaseLine>;
// Optional source amounts. Net bases always come from the items.
export const SupplierAmounts = z.object({
  supplierVat: z.strictObject({ 12: Amount.optional(), 21: Amount.optional() }).optional(),
  supplierTotal: Amount.optional(),
});
export type SupplierAmounts = z.infer<typeof SupplierAmounts>;
export const Purchase = Header.extend({
  ...SupplierAmounts.shape,
  vatClassification: ReceivedVatClassification.optional(),
  lines: z.array(PurchaseLine).min(1, "missing-items").max(100).optional(),
  document: requiredText(64),
  supplier: Party,
  description: requiredText(300),
  receivedOn: ProfileDay,
  net: Amount,
});
export type Purchase = z.infer<typeof Purchase>;
export const ReceivedInvoice = Purchase.extend({
  ...NumberSeriesSnapshot.shape,
  revision: z.int().positive().optional(),
  id: z.string(),
  recipient: Company,
  tax: InvoiceTax,
  bankAccountSnapshot: RegisteredBankAccount.optional(),
});
export type ReceivedInvoice = z.infer<typeof ReceivedInvoice>;
