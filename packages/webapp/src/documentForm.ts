import {
  type Book,
  type Command,
  type Direction,
  type DocumentKind,
  type DocumentRow,
  type Register,
  type Rate,
  type Sale,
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
  other: "Jiný doklad",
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
