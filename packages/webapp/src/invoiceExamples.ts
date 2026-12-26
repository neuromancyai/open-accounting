import { issue, profile, type Invoice } from "@open-accounting/ontology";
import type { InvoiceExample } from "@open-accounting/cloud";
import { decimal } from "./Forms.js";

export const examples = {
  standard: "Faktura s DPH · 21 %",
  reduced: "Snížená sazba · 12 %",
  exempt: "Bez DPH",
  many: "Více položek",
  long: "Dlouhé názvy a adresy",
};
export type ExampleId = keyof typeof examples;
export type SampleData = {
  issuer: string;
  buyer: string;
  seat: string;
  number: string;
  rate: string;
  bankAccount: string;
  variableSymbol: string;
  items: { description: string; quantity: string; price: string }[];
};
export function sampleData(id: ExampleId): SampleData {
  const items = [
    { description: "Návrh vizuální identity", quantity: "1", price: "8500" },
    { description: "Grafické práce", quantity: "4", price: "750" },
  ];
  if (id === "many")
    items.push(
      ...Array.from({ length: 10 }, (_, i) => ({
        description: "Příprava tiskových podkladů · sada " + (i + 1),
        quantity: String(i + 1),
        price: "245,50",
      })),
    );
  if (id === "long")
    items[0].description =
      "Návrh vizuální identity včetně přípravy šablon pro firemní prezentace, tiskové materiály a webové stránky";
  return {
    issuer: "Studio Sever s.r.o.",
    buyer:
      id === "long"
        ? "Ateliér městské architektury a krajinného plánování, společnost s ručením omezeným"
        : "Modrá dílna s.r.o.",
    seat:
      id === "long" ? "Náměstí Československé lidové armády 1284/16, 500 03 Hradec Králové" : "Dlouhá 12, 110 00 Praha",
    number: "FV-" + profile.from.slice(0, 4) + "-001",
    rate: id === "exempt" ? "none" : id === "reduced" ? "12" : "21",
    bankAccount: "123456789/0100",
    variableSymbol: profile.from.slice(0, 4) + "001",
    items,
  };
}
// The same disposable input drives the built-in layout and the server-side Handlebars render.
export function exampleInvoice(data: SampleData): { example: InvoiceExample; invoice: Invoice } {
  const rate = data.rate === "none" ? null : data.rate === "12" ? 12 : 21;
  const year = profile.from.slice(0, 4);
  const example: InvoiceExample = {
    issuer: {
      kind: "company",
      name: data.issuer,
      seat: "Lidická 18, 602 00 Brno",
      ico: "11111111",
      dic: rate ? "CZ11111111" : "",
      registry: { type: "commercial", court: "KS Brno", section: "C", entry: "12345" },
      periods: [{ from: profile.from, regime: "accounting", vatStatus: rate ? "payer" : "non-payer" }],
    },
    sale: {
      number: data.number,
      issuedOn: year + "-03-10",
      suppliedOn: year + "-03-10",
      dueOn: year + "-03-24",
      buyer: { name: data.buyer, seat: data.seat, ico: "22222222", dic: "CZ22222222" },
      variableSymbol: data.variableSymbol,
      bankAccount: data.bankAccount.trim() || undefined,
      rate,
      items: data.items.map((item) => ({
        kind: "service",
        description: item.description,
        quantity: Number(item.quantity),
        unitNet: decimal(item.price),
      })),
    },
  };
  return { example, invoice: issue.run({ company: example.issuer, invoices: [], receipts: [] }, example.sale) };
}
