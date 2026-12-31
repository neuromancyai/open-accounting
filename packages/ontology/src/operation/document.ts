import type { Book } from "../entity/book.js";
import type { Invoice, ReceivedInvoice } from "../entity/invoice.js";
import { invoiceTotal } from "./invoiceTax.js";
import { ContactInput, type Contact, type Party } from "../entity/party.js";
import { bankAccountKey, type RegisteredBankAccount } from "../entity/bankAccount.js";
import { SupportingInput, type SupportingDocument, type Direction, type DocumentKind } from "../entity/document.js";
import { czk, minor, signedMinor } from "../entity/money.js";
import { parseContract, requireFact } from "../diagnostics.js";
import { law } from "../statutes/index.js";
import { calculateVat, finalAdvanceBase, supplyTiming } from "../statutes/2004-235.js";
import { tradingIdentity, documentRegistration, needsVatConfirmation, periodAt } from "./subject.js";

export const saveContact = {
  id: "cz.party.contact",
  schema: ContactInput,
  sources: [law.business, law.details, law.document],
  run(contacts: readonly Contact[], input: ContactInput, editing?: string) {
    const contact = parseContract(ContactInput, input, "cz.party.contact");
    if (contact.ico)
      requireFact(!contacts.some((c) => c.id !== editing && contact.ico === c.ico), "duplicate-contact", "ico");
    if (editing) {
      const previous = contacts.find((c) => c.id === editing);
      requireFact(previous, "document-link", "id");
      const original = ContactInput.parse(previous);
      for (const key of Object.keys(contact) as (keyof ContactInput)[]) {
        if (key === "people" || key === "bankAccounts" || contact[key] === undefined) continue;
        requireFact(JSON.stringify(contact[key]) === JSON.stringify(original[key]), "contact-mismatch", key);
      }
      return {
        ...original,
        people: contact.people ?? original.people,
        bankAccounts: contact.bankAccounts ?? original.bankAccounts,
        revision: (previous.revision ?? 1) + 1,
      };
    }
    requireFact(contact.ico, "invalid-ico", "ico");
    return { ...contact, revision: 1 };
  },
} as const;

// An unchanged link on an edited invoice keeps its original snapshot.
export function pinDocumentLinks(
  party: Party,
  direction: Direction,
  payment: { bankAccount?: string; bankAccountId?: string; bankAccountSnapshot?: RegisteredBankAccount },
  contacts: readonly Contact[],
  ownAccounts: readonly RegisteredBankAccount[],
  previous?: Invoice | ReceivedInvoice,
) {
  const original = previous && ("buyer" in previous ? previous.buyer : previous.supplier);
  const sameContact = original && original.contactId === party.contactId &&
    original.contactRevision === party.contactRevision && original.name === party.name &&
    original.seat === party.seat && original.ico === party.ico && original.dic === party.dic;
  const contact = party.contactId ? contacts.find((c) => c.id === party.contactId) : undefined;
  if (!sameContact && (party.contactId || party.contactRevision)) {
    requireFact(
      contact && contact.name === party.name && contact.seat === party.seat &&
        contact.ico === party.ico && contact.dic === party.dic &&
        (!party.contactRevision || party.contactRevision === (contact.revision ?? 1)),
      "contact-mismatch",
      "contactId",
    );
    party.contactRevision = contact.revision ?? 1;
  }
  if (!payment.bankAccountId) return contact;
  if ((direction === "issued" || sameContact) && previous?.bankAccountSnapshot &&
    previous.bankAccountId === payment.bankAccountId && previous.bankAccount === payment.bankAccount) {
    payment.bankAccountSnapshot = previous.bankAccountSnapshot;
    return { contact, bankAccount: previous.bankAccountSnapshot };
  }
  const registry = direction === "issued" ? ownAccounts : contact?.bankAccounts;
  const bankAccount = registry?.find((a) => a.id === payment.bankAccountId);
  const key = payment.bankAccount && bankAccountKey(payment.bankAccount);
  requireFact(bankAccount && key && key === bankAccountKey(bankAccount.number), "bank-account-mismatch", "bankAccount");
  payment.bankAccountSnapshot = { ...bankAccount };
  if (bankAccount.currencies) payment.bankAccountSnapshot.currencies = [...bankAccount.currencies];
  return { contact, bankAccount };
}

export function sameParty(a: Party, b: Party) {
  if (a.ico && b.ico) return a.ico === b.ico;
  if (a.dic && b.dic) return a.dic === b.dic;
  return a.name === b.name && a.seat === b.seat;
}
const signed = (value: bigint) => (value < 0n ? "-" + czk(-value) : czk(value));
const schema = SupportingInput.superRefine((d, ctx) => {
  if (d.direction === "received" && !d.receivedOn)
    ctx.addIssue({ code: "custom", message: "required-text", path: ["receivedOn"] });
  if (d.direction === "received" && !d.document && d.kind !== "other" && d.kind !== "receipt")
    ctx.addIssue({ code: "custom", message: "required-text", path: ["document"] });
  if (d.direction === "issued" && (d.receivedOn || d.document))
    ctx.addIssue({ code: "custom", message: "invalid-request", path: ["direction"] });
  if (
    (d.receivedOn && d.receivedOn < d.issuedOn) ||
    (d.dueOn && d.dueOn < d.issuedOn) ||
    ("taxableOn" in d && d.taxableOn > d.issuedOn)
  )
    ctx.addIssue({ code: "custom", message: "document-dates", path: ["issuedOn"] });
});
// Documentary evidence only. Links do not create bank movements, deductions, postings or settlements.
export const recordDocument = {
  id: "cz.document.record",
  schema,
  sources: [
    law.document,
    law.business,
    law.details,
    law.advanceTiming,
    law.issue,
    law.calculation,
    law.rate,
    law.base,
    law.advanceBase,
    law.vatAdjustment,
    law.creditNote,
  ],
  run(book: Book, input: SupportingInput): SupportingDocument {
    const data = parseContract(schema, input, "cz.document.record");
    const { direction, number, party } = data;
    const prior = book.supporting ?? [];
    const outbound = direction === "issued";
    const company = tradingIdentity(book.company);
    if (outbound) documentRegistration.run(company.registry, company.kind);
    requireFact(!documentNumberTaken(book, direction, data.kind, data), "duplicate-invoice", "number");
    if (data.document)
      requireFact(
        !prior.some((r) => r.direction === "received" && r.document === data.document && sameParty(r.party, party)) &&
          !book.purchases?.some((r) => r.document === data.document && sameParty(r.supplier, party)),
        "duplicate-document",
        "document",
      );
    const id = "document/" + direction + "/" + number;
    const referenceNumbers: string[] = [];
    const result = { ...data, id, company, referenceNumbers };
    if ("amount" in data) {
      requireFact(minor(data.amount) > 0n, "positive-amount", "amount");
      return { ...result, total: czk(minor(data.amount)) };
    }
    if (outbound) {
      requireFact(!needsVatConfirmation(book.company, data.taxableOn), "vat-confirmation-required");
      requireFact(periodAt(book.company, data.taxableOn).vatStatus === "payer", "vat-not-applicable", "taxableOn");
    } else requireFact(party.dic, "required-text", "dic");
    const { taxableOn, rate, net } = data;
    if (outbound && data.kind !== "correction") supplyTiming.run(taxableOn, data.issuedOn);
    let base = minor(net),
      vat = 0n;
    if (data.kind === "advance-tax") {
      const parent = book.advances?.find((r) => r.id === data.originalId && r.direction === direction);
      requireFact(
        parent && sameParty(parent.party, party) && parent.issuedOn <= taxableOn,
        "document-link",
        "originalId",
      );
      referenceNumbers.push(parent.direction === "received" ? parent.document : parent.number);
      vat = minor(calculateVat.run(net, "net", rate, taxableOn).vat);
    } else if (data.kind === "final") {
      requireFact(new Set(data.advanceIds).size === data.advanceIds.length, "document-link", "advanceIds");
      const bases = data.advanceIds.map((key) => {
        const doc = prior.find((r) => r.id === key);
        requireFact(
          doc &&
            doc.kind === "advance-tax" &&
            doc.direction === direction &&
            doc.rate === rate &&
            doc.taxableOn <= taxableOn &&
            doc.issuedOn <= data.issuedOn &&
            sameParty(doc.party, party) &&
            !prior.some((d) => d.kind === "final" && d.advanceIds.includes(key)),
          "document-link",
          "advanceIds",
        );
        referenceNumbers.push(doc.document ?? doc.number);
        return doc.net;
      });
      const delta = finalAdvanceBase.run({ supplyBase: net, declaredBases: bases });
      requireFact(!delta.startsWith("-") && base > 0n, "document-over-limit", "net");
      base = minor(delta);
      vat = base ? minor(calculateVat.run(delta, "net", rate, taxableOn).vat) : 0n;
    } else {
      const original = outbound
        ? book.invoices.find((r) => r.id === data.originalId)
        : book.purchases?.find((r) => r.id === data.originalId);
      requireFact(
        original &&
          original.rate === rate &&
          sameParty("supplier" in original ? original.supplier : original.buyer, party) &&
          original.suppliedOn <= taxableOn &&
          original.issuedOn <= data.issuedOn,
        "document-link",
        "originalId",
      );
      requireFact(base > 0n, "positive-amount", "net");
      referenceNumbers.push("document" in original ? original.document : original.number);
      let before = minor(original.tax.net),
        previousVat = minor(original.tax.vat);
      for (const d of prior) {
        if (d.kind !== "correction" || d.originalId !== original.id) continue;
        requireFact(d.difference, "document-inconsistent", d.id);
        before += signedMinor(d.difference.base);
        previousVat += signedMinor(d.difference.vat);
      }
      base *= data.change === "decrease" ? -1n : 1n;
      requireFact(before + base >= 0n, "document-over-limit", "net");
      // A full cancellation reverses the actual VAT on the original, including per-line rounding.
      const revised = before + base;
      vat = (revised ? minor(calculateVat.run(czk(revised), "net", rate, taxableOn).vat) : 0n) - previousVat;
    }
    return { ...result, total: signed(base + vat), difference: { base: signed(base), vat: signed(vat) } };
  },
} as const;

export type DocumentRow = {
  id: string;
  direction: Direction;
  kind: DocumentKind;
  number: string;
  party: Party;
  date: string;
  dueOn?: string;
  amount: string;
  document?: string;
  variableSymbol?: string;
  constantSymbol?: string;
  specificSymbol?: string;
  bankAccount?: string;
  bankAccountId?: string;
  description: string;
};
export function documentRows(book: Book): DocumentRow[] {
  const rows: DocumentRow[] = [];
  for (const i of book.invoices)
    rows.push({
      id: i.id,
      direction: "issued",
      kind: "invoice",
      number: i.number,
      party: i.buyer,
      date: i.issuedOn,
      dueOn: i.dueOn,
      amount: invoiceTotal(i),
      variableSymbol: i.variableSymbol,
      constantSymbol: i.constantSymbol,
      specificSymbol: i.specificSymbol,
      bankAccount: i.bankAccount,
      bankAccountId: i.bankAccountId,
      description: i.items.map((r) => r.description).join(", "),
    });
  for (const p of book.purchases ?? [])
    rows.push({
      id: p.id,
      direction: "received",
      kind: "invoice",
      number: p.number,
      party: p.supplier,
      date: p.receivedOn,
      dueOn: p.dueOn,
      amount: invoiceTotal(p),
      document: p.document,
      variableSymbol: p.variableSymbol,
      constantSymbol: p.constantSymbol,
      specificSymbol: p.specificSymbol,
      bankAccount: p.bankAccount,
      bankAccountId: p.bankAccountId,
      description: p.lines?.map((l) => l.description).join(", ") ?? p.description,
    });
  for (const a of book.advances ?? [])
    rows.push({
      id: a.id,
      direction: a.direction,
      kind: "advance",
      number: a.number,
      party: a.party,
      date: a.direction === "issued" ? a.issuedOn : a.receivedOn,
      dueOn: a.dueOn,
      amount: a.amount,
      document: a.direction === "received" ? a.document : undefined,
      variableSymbol: a.variableSymbol,
      bankAccount: a.bankAccount,
      bankAccountId: a.bankAccountId,
      description: a.description,
    });
  for (const d of book.supporting ?? [])
    rows.push({
      id: d.id,
      direction: d.direction,
      kind: d.kind,
      number: d.number,
      party: d.party,
      date: d.receivedOn ?? d.issuedOn,
      dueOn: d.dueOn,
      amount: d.total,
      document: d.document,
      variableSymbol: d.variableSymbol,
      bankAccount: d.bankAccount,
      bankAccountId: d.bankAccountId,
      description: d.description,
    });
  return rows;
}

type Numbered = { number: string; numberSeriesId?: string };

// Advances have their own register. A shared series also reserves numbers across registers.
export function documentNumberTaken(book: Book, direction: Direction, kind: DocumentKind, data: Numbered) {
  const invoices = direction === "issued" ? book.invoices : (book.purchases ?? []);
  const advance = kind === "advance";
  const matches = (row: Numbered, sameRegister: boolean) =>
    (sameRegister && row.number === data.number) ||
    (data.numberSeriesId !== undefined &&
      row.numberSeriesId === data.numberSeriesId &&
      row.number.toUpperCase() === data.number.toUpperCase());
  return (
    invoices.some((row) => matches(row, !advance)) ||
    (book.supporting ?? []).some((row) => row.direction === direction && matches(row, !advance)) ||
    (book.advances ?? []).some((row) => row.direction === direction && matches(row, advance))
  );
}
