import {
  type Book,
  type Command,
  type Direction,
  type DocumentKind,
  type DocumentRow,
  type Observation,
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
  receive,
  recordAdvance,
  recordDocument,
} from "@open-accounting/ontology";
import { decimal, value } from "./Forms.js";
import { agendaPath, documentPath } from "./paths.js";
import { money } from "./display.js";
export const kinds: Record<DocumentKind, string> = {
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
    quantity: SaleItem.shape.quantity.safeParse(integer(row.quantity)).data,
    unitNet: price(row.unitNet),
  }));
  const rates = new Set(data.lines?.map((row) => integer(row.rate?.trim().replace(/%$/, ""))));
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
    rate: rates.size === 1 ? Rate.safeParse([...rates][0]).data : undefined,
  };
}

export function readDocument(f: FormData, kind: DocumentKind, direction: Direction): DocumentCommand {
  const get = (key: string) => value(f, key);
  const common = {
    number: get("number"),
    issuedOn: get("issuedOn"),
    variableSymbol: get("variableSymbol"),
    bankAccount: get("bankAccount") || undefined,
  };
  const party = {
    name: get("name"),
    seat: get("seat"),
    ico: get("ico") || undefined,
    dic: get("dic"),
    contactId: get("contactId") || undefined,
  };
  const incoming = { document: get("document"), receivedOn: get("receivedOn") };
  const dueOn = get("dueOn"),
    description = get("description"),
    amount = decimal(get("amount"));
  const rate = Number(get("rate")) as Rate;
  if (kind === "invoice") {
    const header = {
      ...common,
      dueOn,
      suppliedOn: get("suppliedOn"),
      rate: get("rate") && get("rate") !== "none" ? rate : null,
    };
    const units = f.getAll("unitNet"),
      quantities = f.getAll("quantity"),
      types = f.getAll("kind");
    const lines = f.getAll("description").map((s, i) => ({
      description: String(s).trim(),
      quantity: Number(quantities[i]),
      unitNet: decimal(String(units[i])),
    }));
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
        items: lines.map((l, i) => ({ ...l, kind: types[i] === "goods" ? "goods" : "service" })),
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
  if (c.type === "advance") return total(recordAdvance.run(book, c.data).amount);
  if (c.type === "document") {
    const d = recordDocument.run(book, c.data);
    return (
      (d.difference ? "Základ " + money(d.difference.base) + " Kč · DPH " + money(d.difference.vat) + " Kč · " : "") +
      total(d.total)
    );
  }
  const result = c.type === "issue" ? issue.run(book, c.data) : receive.run(book, c.data);
  const { tax } = result;
  return (
    (tax.rate === null ? "Bez DPH" : "Základ " + money(tax.net) + " Kč · DPH " + money(tax.vat) + " Kč") +
    " · " +
    total("claim" in result ? result.claim.original : tax.gross)
  );
}
