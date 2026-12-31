import { RecognitionData } from "@open-accounting/ontology";
import { SaxesParser } from "saxes";
import type { PassResult } from "./pass.js";

// ISDOC 6.x Invoice XML. Only transcribe known paths, without validating signatures or fetching references.
// https://isdoc.cz/6.0.2/xsd/isdoc-invoice-6.0.2.xsd
const documentTypes = new Map<string, RecognitionData["kind"]>([
  ["1", "invoice"],
  ["2", "correction"],
  ["3", "correction"],
  ["4", "advance"],
  ["5", "advance-tax"],
  ["6", "correction"],
  ["7", "receipt"],
]);
const headerFields = new Map([
  ["DocumentType", "code"],
  ["ID", "number"],
  ["IssueDate", "date"],
  ["TaxPointDate", "taxableOn"],
  ["LocalCurrencyCode", "currency"],
  ["ForeignCurrencyCode", "foreign"],
  ["AccountingSupplierParty/Party/PartyIdentification/ID", "seller"],
  ["AccountingSupplierParty/Party/PartyName/Name", "sellerName"],
  ["AccountingCustomerParty/Party/PartyIdentification/ID", "buyer"],
  ["AccountingCustomerParty/Party/PartyName/Name", "buyerName"],
  ["LegalMonetaryTotal/TaxInclusiveAmount", "amount"],
  ["LegalMonetaryTotal/PayableAmount", "payable"],
  ["LegalMonetaryTotal/TaxInclusiveAmountCurr", "foreignAmount"],
  ["LegalMonetaryTotal/PayableAmountCurr", "foreignPayable"],
  ["Note", "note"],
]);
const paymentPath = "PaymentMeans/Payment/Details";
const paymentFields = new Set(["PaymentDueDate", "VariableSymbol", "ConstantSymbol", "SpecificSymbol", "ID", "BankCode", "IBAN"]);
const linePath = "InvoiceLines/InvoiceLine";
const lineFields = new Map([
  ["Item/Description", "description"],
  ["InvoicedQuantity", "quantity"],
  ["UnitPrice", "unitNet"],
  ["ClassifiedTaxCategory/Percent", "rate"],
  ["LineExtensionAmountTaxInclusive", "amount"],
  ["LineExtensionAmountTaxInclusiveCurr", "foreignAmount"],
]);

export function isdoc(contents: Buffer): PassResult {
  const xml = new SaxesParser({ xmlns: true });
  const path: string[] = [];
  const header: Record<string, string> = {};
  let payment: Record<string, string> = {};
  let seenPayment = false;
  const lines: Record<string, string>[] = [];
  let line: Record<string, string> = {};
  let deposits = false;
  let value = "";
  xml.on("doctype", () => {
    throw new Error("doctype");
  });
  xml.on("opentag", (tag) => {
    if (path.length >= 48) throw new Error("xml-depth");
    path.push(tag.uri === "http://isdoc.cz/namespace/2013" && tag.local.length < 80 ? tag.local : "");
    value = "";
  });
  const read = (text: string) => {
    if (value.length < 4001) value += text.slice(0, 4001 - value.length);
  };
  xml.on("text", read);
  xml.on("cdata", read);
  xml.on("closetag", () => {
    if (path[0] === "Invoice") {
      const field = path.slice(1).join("/");
      if (field === "TaxedDeposits/TaxedDeposit" || field === "NonTaxedDeposits/NonTaxedDeposit") deposits = true;
      if (field === linePath) {
        if (line.description) lines.push(line);
        if (lines.length > 100) throw new Error("too-many-lines");
        line = {};
      } else if (field === paymentPath) {
        // ID and BankCode are siblings in one payment. Never join separate payments or use alternate accounts.
        if (Object.keys(payment).length) {
          const {
            ID, BankCode, IBAN, PaymentDueDate: dueOn,
            VariableSymbol: variableSymbol, ConstantSymbol: constantSymbol, SpecificSymbol: specificSymbol,
          } = payment;
          const bankAccount = ID && BankCode && (!IBAN || /^CZ/i.test(IBAN)) ? ID + "/" + BankCode : IBAN;
          // A single observation can only represent values shared by all payment instructions.
          for (const [key, text] of Object.entries({ dueOn, variableSymbol, constantSymbol, specificSymbol, bankAccount })) {
            if (!seenPayment && text) header[key] = text;
            else if (header[key] !== text) delete header[key];
          }
          seenPayment = true;
          payment = {};
        }
      } else if (field.startsWith(paymentPath + "/")) {
        const key = field.slice(paymentPath.length + 1);
        if (paymentFields.has(key) && value.trim()) payment[key] = value.trim();
      } else if (value.trim()) {
        const item = field.startsWith(linePath + "/");
        const key = item ? lineFields.get(field.slice(linePath.length + 1)) : headerFields.get(field);
        if (key) (item ? line : header)[key] ??= value.trim();
      }
    }
    path.pop();
    value = "";
  });
  xml.write(new TextDecoder("utf-8", { fatal: true }).decode(contents)).close();

  const { code, amount: localAmount, payable, foreign, foreignAmount, foreignPayable, ...fields } = header;
  const kind = documentTypes.get(code);
  if (!kind) return { status: "unsupported" };
  if (!fields.number) throw new Error("missing-number");
  const amount = foreign ? (foreignAmount ?? foreignPayable) : (localAmount ?? payable);
  if (amount) fields.amount = amount;
  if (foreign) fields.currency = foreign;
  for (const item of lines) {
    if (foreign) {
      if (item.foreignAmount) item.amount = item.foreignAmount;
      else delete item.amount;
      delete item.unitNet; // ISDOC UnitPrice is always in the local currency.
    }
    delete item.foreignAmount;
  }
  const data = RecognitionData.parse({
    ...fields,
    kind: kind === "invoice" && deposits ? "final" : kind,
    ...(lines.length && { lines }),
  });
  return { status: "recognized", data, method: "isdoc" };
}
