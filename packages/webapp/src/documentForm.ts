import {
  type Book,
  type Command,
  type Direction,
  type DocumentKind,
  type DocumentRow,
  type EvidenceKind,
  type InvoiceRate,
  type Observation,
  type PaymentMethod,
  type Register,
  type Sale,
  Amount,
  DateOnly,
  Dic,
  DocumentBankAccount,
  DocumentReference,
  Ico,
  ProfileDay,
  Rate,
  SaleItem,
  czk,
  minor,
  purchaseNet,
  issue,
  invoiceTaxBreakdown,
  receive,
  recordAdvance,
  recordDocument,
} from "@open-accounting/ontology";
import { decimal, value } from "./Forms.js";
import { agendaPath, documentPath } from "./paths.js";
import { money } from "./display.js";
export const paymentMethods: Record<PaymentMethod, string> = {
  transfer: "Bankovní převod",
  cash: "Hotově",
  card: "Kartou",
  other: "Jiná forma úhrady",
};
export const invoiceKinds = ["invoice", "advance", "advance-tax", "final", "correction"] as const satisfies readonly DocumentKind[];
export type InvoiceKind = (typeof invoiceKinds)[number];
export function isInvoiceKind(kind: string | null | undefined): kind is InvoiceKind {
  return invoiceKinds.some((value) => value === kind);
}

export const kinds: Record<EvidenceKind, string> = {
  unknown: "Typ neurčen",
  order: "Objednávka",
  "order-confirmation": "Potvrzení objednávky",
  "delivery-note": "Dodací list",
  invoice: "Faktura",
  advance: "Zálohová faktura",
  "advance-tax": "Daňový doklad k přijaté platbě",
  final: "Vyúčtovací faktura",
  correction: "Opravný daňový doklad",
  receipt: "Účtenka",
  other: "Jiný přijatý doklad",
};
export function registerFor(direction: Direction, kind: DocumentKind): Register {
  if (kind === "advance") return direction === "issued" ? "issuedAdvance" : "receivedAdvance";
  return direction === "issued" ? "invoice" : "purchase";
}
export function rowLink(root: string, row: Pick<DocumentRow, "direction" | "kind" | "id">) {
  const page = registerFor(row.direction, row.kind);
  return row.kind === "invoice" || row.kind === "advance"
    ? documentPath(root, page, row.id)
    : agendaPath(root, page) + "?record=" + encodeURIComponent(row.id);
}
export type DocumentCommand = Exclude<Command, { type: "settle" }>;

// Only copy compatible source fields. A total is neither a net unit price nor a tax base.
export function documentDefaults(data: Observation, direction: Direction) {
  const received = direction === "received";
  const inCzk = /^(CZK|Kč)$/i.test(data.currency?.trim() ?? "");
  const price = (text?: string) => {
    const amount = inCzk && Amount.safeParse(decimal(text ?? "")).data;
    return amount ? czk(minor(amount)) : undefined;
  };
  const integer = (text?: string) => {
    const value = decimal(text ?? "");
    return /^\d+(?:\.0+)?$/.test(value) ? Number(value) : undefined;
  };
  const lines = data.lines?.map((row) => ({
    description: row.description,
    productCode: row.productCode,
    unit: row.unit,
    rate: Rate.safeParse(integer(row.rate?.trim().replace(/%$/, ""))).data,
    quantity: SaleItem.shape.quantity.safeParse(integer(row.quantity)).data,
    unitNet: price(row.unitNet),
  }));
  const rates = new Set(lines?.map((row) => row.rate));
  return {
    name: received ? data.sellerName : data.buyerName,
    ico: Ico.safeParse(received ? data.seller || data.issuer : data.buyer || data.recipient).data,
    dic: Dic.safeParse(received ? data.sellerVatId || data.issuerVatId : data.buyerVatId || data.recipientVatId).data,
    number: data.number ?? "",
    variableSymbol: DocumentReference.safeParse(data.variableSymbol).data ?? "",
    // An uploaded payment instruction must never set our own collection account.
    bankAccount: received ? DocumentBankAccount.safeParse(data.bankAccount).data : undefined,
    issuedOn: ProfileDay.safeParse(data.date).data ?? "",
    dueOn: DateOnly.safeParse(data.dueOn).data ?? "",
    taxableOn: ProfileDay.safeParse(data.taxableOn).data ?? "",
    amount: price(data.amount),
    description: lines?.length === 1 ? lines[0].description : undefined,
    lines,
    rate: rates.has(12) && rates.has(21) ? "mixed" as const : rates.size === 1 ? lines?.[0]?.rate : undefined,
  };
}

export function invoiceItems(f: FormData, pricedOnly = false) {
  const units = f.getAll("unitNet");
  const quantities = f.getAll("quantity");
  const codes = f.getAll("productCode");
  const measures = f.getAll("unit");
  const types = f.getAll("kind");
  const rates = f.getAll("lineRate");
  const descriptions = f.getAll("description");
  // Select row indices once so every column stays aligned when pricing an incomplete table.
  const indices = descriptions.map((_, i) => i).filter((i) => !pricedOnly || String(units[i] ?? "").trim());
  const mode = value(f, "rate");
  const single = mode && mode !== "none" ? Number(mode) as Rate : null;
  const rowRates = new Set(indices.map((i) => Number(rates[i]) as Rate));
  const rate: InvoiceRate = mode !== "mixed" ? single : rowRates.size === 1 ? Number(rates[indices[0]]) as Rate : "mixed";
  const lines = indices.map((i) => ({
    description: String(descriptions[i]).trim(),
    productCode: String(codes[i] ?? "").trim() || undefined,
    unit: String(measures[i] ?? "").trim() || undefined,
    ...(rate === "mixed" && { rate: Number(rates[i]) as Rate }),
    quantity: Number(quantities[i]),
    unitNet: decimal(String(units[i])),
  }));
  const items = lines.map((line, i) => ({
    ...line, kind: types[indices[i]] === "goods" ? "goods" as const : "service" as const,
  }));
  return { rate, lines, items };
}

export function readDocument(f: FormData, kind: DocumentKind, direction: Direction): DocumentCommand {
  const get = (key: string) => value(f, key);
  const common = {
    number: get("number"),
    numberSeriesId: get("numberSeriesId") || undefined,
    numberSeriesVersion: Number(get("numberSeriesVersion")) || undefined,
    issuedOn: get("issuedOn"),
    variableSymbol: get("variableSymbol"),
    bankAccount: get("bankAccount") || undefined,
    bankAccountId: get("bankAccountId") || undefined,
  };
  const party = {
    name: get("name"),
    seat: get("seat"),
    ico: get("ico") || undefined,
    dic: get("dic"),
    contactId: get("contactId") || undefined,
    contactRevision: Number(get("contactRevision")) || undefined,
  };
  const incoming = { document: get("document"), receivedOn: get("receivedOn") };
  const dueOn = get("dueOn"),
    description = get("description"),
    amount = decimal(get("amount"));
  const rate = Number(get("rate")) as Rate;
  if (kind === "invoice") {
    const { rate: invoiceRate, lines, items } = invoiceItems(f);
    const header = {
      ...common,
      dueOn,
      suppliedOn: get("suppliedOn"),
      accountingDate: get("accountingDate") || undefined,
      paymentMethod: (get("paymentMethod") || undefined) as PaymentMethod | undefined,
      note: get("note") || undefined,
      rate: invoiceRate,
    };
    if (direction === "received")
      return {
        type: "receive",
        data: { ...header, ...incoming, description, lines, net: purchaseNet(lines), supplier: party },
      };
    return {
      type: "issue",
      data: {
        ...header,
        buyer: party,
        precision: get("precision") as Sale["precision"],
        items,
      },
    };
  }
  if (kind === "advance") {
    const request = { ...common, party, description, amount, dueOn };
    return {
      type: "advance",
      data: direction === "issued" ? { ...request, direction } : { ...request, direction, ...incoming },
    };
  }
  const details = {
    ...common,
    party,
    direction,
    description,
    dueOn: dueOn || undefined,
    document: incoming.document || undefined,
    receivedOn: incoming.receivedOn || undefined,
  };
  if (kind === "receipt" || kind === "other")
    return { type: "document", data: { ...details, direction: "received", kind, amount } };
  const tax = { ...details, net: decimal(get("net")), taxableOn: get("taxableOn"), rate };
  if (kind === "final")
    return { type: "document", data: { ...tax, kind, advanceIds: f.getAll("advanceIds").map(String) } };
  const originalId = get("originalId");
  if (kind === "correction")
    return {
      type: "document",
      data: { ...tax, kind, originalId, change: get("change") === "increase" ? "increase" : "decrease" },
    };
  return { type: "document", data: { ...tax, kind, originalId } };
}
export function previewDocument(book: Book, c: DocumentCommand) {
  const total = (s: string) => "Celkem " + money(s) + " Kč";
  if (c.type === "advance") return { label: total(recordAdvance.run(book, c.data).amount) };
  if (c.type === "document") {
    const d = recordDocument.run(book, c.data);
    return { label:
      (d.difference ? "Základ " + money(d.difference.base) + " Kč · DPH " + money(d.difference.vat) + " Kč · " : "") +
      total(d.total) };
  }
  const result = c.type === "issue" ? issue.run(book, c.data) : receive.run(book, c.data);
  const { tax } = result;
  const amount = "claim" in result ? result.claim.original : tax.gross;
  const summary = invoiceTaxBreakdown(result).map((t) =>
    t.rate === null ? "Bez DPH" : "Základ " + money(t.net) + " Kč · DPH " + t.rate + " % · " + money(t.vat) + " Kč",
  );
  return { label: summary.join("\n") + " · " + total(amount), amount };
}
