import { z } from "zod";
import { requiredText, DateOnly, ProfileDay, Amount } from "./primitive.js";
import { Party } from "./party.js";
import { RegisteredBankAccount } from "./bankAccount.js";
import { Company } from "./subject.js";
import { Entry } from "./journal.js";
import { law } from "../statutes/index.js";

export const Rate = z.literal([12, 21], { error: "unsupported-rate" });
export type Rate = z.infer<typeof Rate>;
export const SaleRate = Rate.nullable();
export type SaleRate = z.infer<typeof SaleRate>;
export const InvoiceRate = z.union([SaleRate, z.literal("mixed")], { error: "unsupported-rate" });
export type InvoiceRate = z.infer<typeof InvoiceRate>;
export const PaymentMethod = z.enum(["transfer", "cash", "card", "other"]);
export type PaymentMethod = z.infer<typeof PaymentMethod>;
const Tax = z.object({ taxableOn: ProfileDay.nullable(), rate: SaleRate, net: Amount, vat: Amount, gross: Amount });
export type InvoiceTaxPart = z.infer<typeof Tax>;
const InvoiceTax = z.union([Tax, Tax.extend({ rate: z.literal("mixed"), breakdown: z.array(Tax).length(2) })]);
export const DocumentReference = z.string().regex(/^\d{0,10}$/, "invalid-variable-symbol");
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
  bankAccount: DocumentBankAccount.optional(),
  bankAccountId: z.uuid().optional(),
  paymentMethod: PaymentMethod.optional(),
  accountingDate: ProfileDay.optional(),
  note: requiredText(2000).optional(),
});
const Header = InvoiceDetails.extend({
  number: requiredText(40),
  suppliedOn: ProfileDay,
  issuedOn: ProfileDay,
  dueOn: DateOnly,
  rate: InvoiceRate,
});
const SaleHeader = Header.extend({
  buyer: Party,
  precision: z.enum(["haler", "koruna"], { error: "unsupported-precision" }).optional(),
});
export const SaleItem = z.object(
  {
    description: requiredText(300),
    productCode: requiredText(64).optional(),
    unit: requiredText(16).optional(),
    kind: z.enum(["goods", "service"], { error: "unsupported-supply" }),
    quantity: z.number({ error: "invalid-quantity" }).int("invalid-quantity").positive("invalid-quantity"),
    unitNet: Amount,
  },
  { error: "unsupported-supply" },
);
export type SaleItem = z.infer<typeof SaleItem>;
// The historical single-line command remains valid. An explicit items list always takes precedence.
export const SingleSale = SaleHeader.extend({ ...SaleItem.shape, rate: SaleRate });
const Item = SaleItem.extend({ rate: SaleRate.optional() });
export const ItemizedSale = SaleHeader.extend({
  items: z.array(Item, { error: "missing-items" }).min(1, "missing-items"),
});
export const Sale = z.union([ItemizedSale, SingleSale.extend({ items: z.never().optional() })]);
export type Sale = z.infer<typeof SingleSale> | z.infer<typeof ItemizedSale>;
export const Invoice = SaleHeader.extend({
  ...NumberSeriesSnapshot.shape,
  bankAccountSnapshot: RegisteredBankAccount.optional(),
  items: z.array(Item.extend({ tax: Tax })),
  id: z.string(),
  issuer: Company,
  tax: InvoiceTax,
  claim: z.object({ id: z.string(), invoiceId: z.string(), original: Amount }),
  entry: Entry,
});
export type Invoice = z.infer<typeof Invoice>;

export const PurchaseLine = Item.omit({ kind: true });
export type PurchaseLine = z.infer<typeof PurchaseLine>;
export const Purchase = Header.extend({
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
  id: z.string(),
  recipient: Company,
  tax: InvoiceTax,
  bankAccountSnapshot: RegisteredBankAccount.optional(),
});
export type ReceivedInvoice = z.infer<typeof ReceivedInvoice>;
