import { czk, documentRegistration, Invoice, invoiceTaxBreakdown, minor, type InvoiceTaxPart } from "@open-accounting/ontology";
import { invoiceIban } from "./fields.js";

// ISDOC 6.0.2, ordinary domestic invoices only. https://isdoc.cz/6.0.2/doc/isdoc.html
function xml(value: string) {
  // Reject characters XML 1.0 cannot represent instead of silently changing the record.
  if (/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(value)) throw new Error("invalid-xml-character");
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("\r", "&#13;");
}

// UUIDv5, using a fixed Open Accounting namespace. Exporting the same invoice
// again, even in another browser, must identify the same document.
async function invoiceUuid(invoice: Invoice) {
  const namespace = Uint8Array.of(0x63, 0x10, 0x9d, 0x63, 0x2c, 0xf2, 0x43, 0x02, 0xad, 0xba, 0x7a, 0x50, 0x97, 0x93, 0xbd, 0x36);
  const name = new TextEncoder().encode(JSON.stringify([invoice.issuer.ico, invoice.issuedOn, invoice.number]));
  const data = new Uint8Array(namespace.length + name.length);
  data.set(namespace);
  data.set(name, namespace.length);
  const uuid = new Uint8Array(await crypto.subtle.digest("SHA-1", data), 0, 16);
  uuid[6] = (uuid[6] & 15) | 0x50;
  uuid[8] = (uuid[8] & 63) | 0x80;
  return Array.from(uuid, (byte, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + byte.toString(16).padStart(2, "0")).join("");
}

function party({ ico, name, seat, dic }: Invoice["buyer"], registration = "") {
  // The invoice snapshot has a single address string. Split common Czech
  // addresses conservatively and retain any unstructured text as a full line.
  const address = /^(.+),\s*(\d{3})\s?(\d{2})\s+(.+)$/u.exec(seat);
  const line = address?.[1] ?? seat;
  const street = /^([^,]+?)\s+(\d+(?:\/\d+)?[a-zA-Z]?)$/u.exec(line);
  return `<Party>
    <PartyIdentification><ID>${xml(ico ?? "")}</ID></PartyIdentification>
    <PartyName><Name>${xml(name)}</Name></PartyName>
    <PostalAddress>
      <StreetName>${xml(street?.[1] ?? line)}</StreetName>
      <BuildingNumber>${xml(street?.[2] ?? "")}</BuildingNumber>
      <CityName>${xml(address?.[4] ?? "")}</CityName>
      <PostalZone>${address ? address[2] + address[3] : ""}</PostalZone>
      <Country><IdentificationCode>CZ</IdentificationCode><Name>Česká republika</Name></Country>
    </PostalAddress>
    ${dic ? `<PartyTaxScheme><CompanyID>${xml(dic)}</CompanyID><TaxScheme>VAT</TaxScheme></PartyTaxScheme>` : ""}
    ${registration ? `<RegisterIdentification><Preformatted>${xml(registration)}</Preformatted></RegisterIdentification>` : ""}
  </Party>`;
}

function line(item: Invoice["items"][number], index: number) {
  const { tax, unit, productCode } = item;
  // Unit price including tax is informational. Keep all four decimal places
  // and use the exact saved line amounts for both totals and VAT.
  const gross = minor(item.unitNet) * BigInt(100 + (tax.rate ?? 0));
  const unitGross = String(gross / 10000n) + "." + String(gross % 10000n).padStart(4, "0");
  return `<InvoiceLine>
      <ID>${index + 1}</ID>
      <InvoicedQuantity${unit ? ` unitCode="${xml(unit)}"` : ""}>${item.quantity}</InvoicedQuantity>
      <LineExtensionAmount>${tax.net}</LineExtensionAmount>
      <LineExtensionAmountTaxInclusive>${tax.gross}</LineExtensionAmountTaxInclusive>
      <LineExtensionTaxAmount>${tax.vat}</LineExtensionTaxAmount>
      <UnitPrice>${item.unitNet}</UnitPrice>
      <UnitPriceTaxInclusive>${unitGross}</UnitPriceTaxInclusive>
      <ClassifiedTaxCategory>
        <Percent>${tax.rate ?? 0}</Percent>
        <VATCalculationMethod>0</VATCalculationMethod>
        <VATApplicable>${tax.rate !== null}</VATApplicable>
      </ClassifiedTaxCategory>
      <Item>
        <Description>${xml(item.description)}</Description>
        ${productCode ? `<SellersItemIdentification><ID>${xml(productCode)}</ID></SellersItemIdentification>` : ""}
      </Item>
    </InvoiceLine>`;
}

function subtotal({ net, vat, gross, rate }: InvoiceTaxPart) {
  return `<TaxSubTotal>
      <TaxableAmount>${net}</TaxableAmount>
      <TaxAmount>${vat}</TaxAmount>
      <TaxInclusiveAmount>${gross}</TaxInclusiveAmount>
      <AlreadyClaimedTaxableAmount>0.00</AlreadyClaimedTaxableAmount>
      <AlreadyClaimedTaxAmount>0.00</AlreadyClaimedTaxAmount>
      <AlreadyClaimedTaxInclusiveAmount>0.00</AlreadyClaimedTaxInclusiveAmount>
      <DifferenceTaxableAmount>${net}</DifferenceTaxableAmount>
      <DifferenceTaxAmount>${vat}</DifferenceTaxAmount>
      <DifferenceTaxInclusiveAmount>${gross}</DifferenceTaxInclusiveAmount>
      <TaxCategory><Percent>${rate ?? 0}</Percent><VATApplicable>${rate !== null}</VATApplicable></TaxCategory>
    </TaxSubTotal>`;
}

function bankDetails({ bankAccount, variableSymbol, constantSymbol, specificSymbol, dueOn }: Invoice, iban: string) {
  const domestic = /^CZ\d{22}$/.test(iban);
  let account = "";
  if (domestic) {
    const prefix = iban.slice(8, 14).replace(/^0+/, "");
    account = bankAccount?.includes("/")
      ? bankAccount.replace(/\s/g, "").split("/")[0]
      : (prefix && prefix + "-") + iban.slice(14).replace(/^0+/, "");
  }
  return `<Details>
        <PaymentDueDate>${dueOn}</PaymentDueDate>
        <ID>${account}</ID><BankCode>${domestic ? iban.slice(4, 8) : ""}</BankCode>
        <Name/><IBAN>${iban}</IBAN><BIC/>
        ${variableSymbol ? `<VariableSymbol>${variableSymbol}</VariableSymbol>` : ""}
        ${constantSymbol ? `<ConstantSymbol>${constantSymbol}</ConstantSymbol>` : ""}
        ${specificSymbol ? `<SpecificSymbol>${specificSymbol}</SpecificSymbol>` : ""}
      </Details>`;
}

/** Produce an unsigned, standalone ISDOC XML file from a saved invoice snapshot. */
export async function renderIsdoc(input: Invoice): Promise<string> {
  const invoice = Invoice.parse(input);
  const { issuer, buyer, tax, claim, paymentMethod, bankAccount, variableSymbol, constantSymbol, specificSymbol } = invoice;
  const registration = issuer.registry ? documentRegistration.run(issuer.registry) : "";
  const rounding = minor(claim.original) - minor(tax.gross);
  const iban = invoiceIban(bankAccount ?? "");
  const code = paymentMethod && { transfer: 42, card: 48, cash: 10, other: undefined }[paymentMethod];
  // Public fields with no applicable structured slot. Never export the internal note.
  const notes = [
    tax.rate === null && "Datum plnění " + invoice.suppliedOn,
    paymentMethod === "other" && "Jiná forma úhrady",
    code !== 42 && "Datum splatnosti " + invoice.dueOn,
    code !== 42 && variableSymbol && "Variabilní symbol " + variableSymbol,
    code !== 42 && constantSymbol && "Konstantní symbol " + constantSymbol,
    code !== 42 && specificSymbol && "Specifický symbol " + specificSymbol,
    bankAccount && (code !== 42 || !iban) && "Bankovní účet " + bankAccount,
  ].filter(Boolean).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="http://isdoc.cz/namespace/2013" version="6.0.2">
  <DocumentType>1</DocumentType>
  <ID>${xml(invoice.number)}</ID>
  <UUID>${await invoiceUuid(invoice)}</UUID>
  <IssuingSystem>Open Accounting</IssuingSystem>
  <IssueDate>${invoice.issuedOn}</IssueDate>
  ${tax.rate !== null ? `<TaxPointDate>${invoice.suppliedOn}</TaxPointDate>` : ""}
  <VATApplicable>${tax.rate !== null}</VATApplicable>
  <ElectronicPossibilityAgreementReference/>
  ${notes ? `<Note>${xml(notes)}</Note>` : ""}
  <LocalCurrencyCode>CZK</LocalCurrencyCode>
  <CurrRate>1</CurrRate>
  <RefCurrRate>1</RefCurrRate>
  <AccountingSupplierParty>${party(issuer, registration)}</AccountingSupplierParty>
  <AccountingCustomerParty>${party(buyer)}</AccountingCustomerParty>
  <InvoiceLines>
    ${invoice.items.map(line).join("\n    ")}
  </InvoiceLines>
  <TaxTotal>
    ${invoiceTaxBreakdown(invoice).map(subtotal).join("\n    ")}
    <TaxAmount>${tax.vat}</TaxAmount>
  </TaxTotal>
  <LegalMonetaryTotal>
    <TaxExclusiveAmount>${tax.net}</TaxExclusiveAmount>
    <TaxInclusiveAmount>${tax.gross}</TaxInclusiveAmount>
    <AlreadyClaimedTaxExclusiveAmount>0.00</AlreadyClaimedTaxExclusiveAmount>
    <AlreadyClaimedTaxInclusiveAmount>0.00</AlreadyClaimedTaxInclusiveAmount>
    <DifferenceTaxExclusiveAmount>${tax.net}</DifferenceTaxExclusiveAmount>
    <DifferenceTaxInclusiveAmount>${tax.gross}</DifferenceTaxInclusiveAmount>
    <PayableRoundingAmount>${rounding < 0n ? "-" + czk(-rounding) : czk(rounding)}</PayableRoundingAmount>
    <PaidDepositsAmount>0.00</PaidDepositsAmount>
    <PayableAmount>${claim.original}</PayableAmount>
  </LegalMonetaryTotal>
  ${code ? `<PaymentMeans>
    <Payment>
      <PaidAmount>${claim.original}</PaidAmount>
      <PaymentMeansCode>${code}</PaymentMeansCode>
      ${code === 42 ? bankDetails(invoice, iban) : ""}
    </Payment>
  </PaymentMeans>` : ""}
</Invoice>`;
}
