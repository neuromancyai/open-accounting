import { bankAccountKey, documentRegistration, invoiceTaxBreakdown, type Direction, type DocumentKind, type Invoice } from "@open-accounting/ontology";

const issuedInvoice = { documentType: "invoice", direction: "issued" } as const satisfies {
  documentType: DocumentKind;
  direction: Direction;
};
const date = (v: string) => v.split("-").reverse().join(".");
const money = (v: string) => v.replace(".", ",");
const paymentMethods = { transfer: "Bankovní převod", cash: "Hotově", card: "Kartou", other: "Jiná forma úhrady" };
export function invoiceIban(account: string) {
  const key = bankAccountKey(account);
  // bankAccountKey normalizes both domestic formats to the 20-digit Czech BBAN.
  // For the IBAN check digits, CZ00 expands to 123500.
  return /^\d{20}$/.test(key)
    ? "CZ" + String(98n - BigInt(key + "123500") % 97n).padStart(2, "0") + key
    : key;
}
function paymentFields(method: string, account: string, amount: string) {
  return { method, iban: invoiceIban(account), amount, displayAmount: money(amount), currency: "CZK" };
}
export function invoiceFields(i: Invoice, remaining = i.claim.original, draft = false) {
  const fields = ({ name, seat, ico, dic }: Invoice["buyer"]) => ({ name, seat, ico: ico ?? "", dic });
  const taxGroups = invoiceTaxBreakdown(i).map((tax) => ({
    rate: tax.rate ?? "",
    net: money(tax.net),
    vat: money(tax.vat),
    gross: money(tax.gross),
  }));
  return {
    ...issuedInvoice,
    draft,
    number: i.number,
    issuer: fields(i.issuer),
    buyer: fields(i.buyer),
    registration: i.issuer.registry ? documentRegistration.run(i.issuer.registry) : "",
    issuedOn: date(i.issuedOn),
    dueOn: date(i.dueOn),
    suppliedOn: date(i.suppliedOn),
    paymentMethod: i.paymentMethod ? paymentMethods[i.paymentMethod] : "",
    payment: paymentFields(i.paymentMethod ?? "", i.bankAccount ?? "", remaining),
    bankAccount: i.bankAccount ?? "",
    variableSymbol: i.variableSymbol ?? "",
    constantSymbol: i.constantSymbol ?? "",
    specificSymbol: i.specificSymbol ?? "",
    hasVat: i.rate !== null,
    rate: i.rate === "mixed" ? taxGroups.map((tax) => tax.rate).join(" / ") : (i.rate ?? ""),
    taxGroups,
    net: money(i.tax.net),
    gross: money(i.tax.gross),
    vat: money(i.tax.vat),
    total: money(i.claim.original),
    items: i.items.map((r) => ({
      description: r.description,
      productCode: r.productCode ?? "",
      quantity: r.quantity,
      unit: r.unit ?? "",
      unitNet: money(r.unitNet),
      rate: r.tax.rate ?? "",
      net: money(r.tax.net),
      vat: money(r.tax.vat),
      gross: money(r.tax.gross),
    })),
  };
}
export type PreviewFields = ReturnType<typeof invoiceFields>;
export const sample: PreviewFields = {
  ...issuedInvoice,
  draft: false,
  number: "FV-00001",
  issuer: { name: "Firma", seat: "Brno", ico: "11111111", dic: "CZ11111111" },
  buyer: { name: "Klient", seat: "Praha", ico: "", dic: "" },
  registration: "KS Brno",
  issuedOn: "01.03.2026",
  suppliedOn: "01.03.2026",
  dueOn: "15.03.2026",
  variableSymbol: "1",
  constantSymbol: "",
  specificSymbol: "",
  bankAccount: "123456789/0100",
  paymentMethod: "Bankovní převod",
  payment: paymentFields("transfer", "123456789/0100", "121.00"),
  hasVat: true,
  rate: 21,
  taxGroups: [{ rate: 21, net: "100,00", vat: "21,00", gross: "121,00" }],
  net: "100,00",
  vat: "21,00",
  gross: "121,00",
  total: "121,00",
  items: [{
    description: "Služba",
    productCode: "",
    quantity: 1,
    unit: "hod.",
    unitNet: "100,00",
    rate: 21,
    net: "100,00",
    vat: "21,00",
    gross: "121,00",
  }],
};
