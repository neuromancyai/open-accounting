import { simulate } from "./operation/work.js";
import type { ChangeSet, WorkOperation } from "./entity/work.js";
import { processEvidence, registerEvent } from "./operation/evidence.js";
import type { Artifact, EvidenceDocument, Activity, BusinessLine } from "./entity/evidence.js";
import type { RecognitionClassification, RecognitionData } from "./entity/recognition.js";
import type { Contact } from "./entity/party.js";
import type { RegisteredBankAccount } from "./entity/bankAccount.js";
import type { PurchaseLine } from "./entity/invoice.js";
import { recordDocument, saveContact } from "./operation/document.js";
import { advanceTaxPoint, finalAdvanceBase } from "./statutes/2004-235.js";
import { recordAdvance } from "./operation/advance.js";
import { suggestNumber } from "./operation/numbering.js";
import { post, journal } from "./operation/post.js";
import { issue } from "./operation/issue.js";
import { z } from "zod";
import { applyCredit, settle } from "./operation/settle.js";
import { receive } from "./operation/receive.js";
import type { Book } from "./entity/book.js";
import type { Sale } from "./entity/invoice.js";
import { openBusiness, registerCompany, identifySubject, documentRegistration } from "./operation/subject.js";
import { taxIdentification } from "./statutes/2009-280.js";
import { legislation, instrument } from "./legislation.js";
import { profile } from "./parameters.js";
import type { SubjectPeriod } from "./entity/subject.js";
import { journalEntryBalance, minimumAccountingDuration, simpleAccountingCriteria } from "./statutes/1991-563.js";
import { calculateVat, domesticSaleTax, supplyTiming, invoicePayable } from "./statutes/2004-235.js";
import {
  businessPeriods,
  completeDeclaration,
  updateVatHistory,
  declarationRequirements,
  incomeBasis,
  businessRegimes,
} from "./operation/subject.js";
import { projectBook, incomeRecords } from "./operation/projections.js";
import { law } from "./statutes/index.js";
import { inventory, standards } from "./statutes/inventory.js";
import { postingPairs, receivables, totals, verifyBook } from "./operation/book.js";

export const contracts = {
  simulate,
  processEvidence,
  registerEvent,
  recordDocument,
  saveContact,
  advanceTaxPoint,
  finalAdvanceBase,
  recordAdvance,
  suggestNumber,
  taxIdentification,
  identifySubject,
  documentRegistration,
  declarationRequirements,
  openBusiness,
  businessPeriods,
  completeDeclaration,
  updateVatHistory,
  minimumAccountingDuration,
  simpleAccountingCriteria,
  incomeBasis,
  projectBook,
  incomeRecords,
  domesticSaleTax,
  registerCompany,
  supplyTiming,
  calculateVat,
  invoicePayable,
  journalEntryBalance,
  post,
  issue,
  receive,
  applyCredit,
  settle,
  journal,
  receivables,
  totals,
  postingPairs,
  verifyBook,
};

const modules = {
  simulate: "operation/work.ts",
  processEvidence: "operation/evidence.ts",
  registerEvent: "operation/evidence.ts",
  recordDocument: "operation/document.ts",
  saveContact: "operation/document.ts",
  advanceTaxPoint: "statutes/2004-235.ts",
  finalAdvanceBase: "statutes/2004-235.ts",
  recordAdvance: "operation/advance.ts",
  suggestNumber: "operation/numbering.ts",
  taxIdentification: "statutes/2009-280.ts",
  identifySubject: "operation/subject.ts",
  documentRegistration: "operation/subject.ts",
  declarationRequirements: "operation/subject.ts",
  openBusiness: "operation/subject.ts",
  businessPeriods: "operation/subject.ts",
  completeDeclaration: "operation/subject.ts",
  updateVatHistory: "operation/subject.ts",
  minimumAccountingDuration: "statutes/1991-563.ts",
  simpleAccountingCriteria: "statutes/1991-563.ts",
  incomeBasis: "operation/subject.ts",
  projectBook: "operation/projections.ts",
  incomeRecords: "operation/projections.ts",
  domesticSaleTax: "statutes/2004-235.ts",
  receivables: "operation/book.ts",
  totals: "operation/book.ts",
  postingPairs: "operation/book.ts",
  verifyBook: "operation/book.ts",
  registerCompany: "operation/subject.ts",
  calculateVat: "statutes/2004-235.ts",
  supplyTiming: "statutes/2004-235.ts",
  invoicePayable: "statutes/2004-235.ts",
  journalEntryBalance: "statutes/1991-563.ts",
  applyCredit: "operation/settle.ts",
  post: "operation/post.ts",
  receive: "operation/receive.ts",
  issue: "operation/issue.ts",
  settle: "operation/settle.ts",
  journal: "operation/post.ts",
} as const satisfies Record<keyof typeof contracts, string>;

type WithSchema = Extract<(typeof contracts)[keyof typeof contracts], { schema: z.ZodType }>;
const definitions = {
  [simulate.id]: "Náhled souvisejících změn a jejich dopadů před potvrzením",
  [processEvidence.id]: "Třídění a doložení podkladů bez účetního zápisu",
  [registerEvent.id]: "Objednávka, dodání a plnění po položkách",
  [recordDocument.id]: "Evidence dalších přijatých a navazujících daňových dokladů",
  [saveContact.id]: "Kontaktní údaje obchodního partnera",
  [advanceTaxPoint.id]: "Vznik povinnosti přiznat daň z přijaté úplaty",
  [finalAdvanceBase.id]: "Základ daně při vyúčtování záloh",
  [recordAdvance.id]: "Evidence výzvy k úhradě zálohy",
  [suggestNumber.id]: "Návrh čísla dokladu v číselné řadě",
  [taxIdentification.id]: "Předpona českého DIČ",
  [documentRegistration.id]: "Údaj o zápisu na obchodní listině",
  [identifySubject.id]: "Identita ekonomického subjektu",
  [openBusiness.id]: "Založení evidence subjektu",
  [businessPeriods.id]: "Období evidence a vztah k DPH",
  [updateVatHistory.id]: "Změny vztahu k DPH a zdaňovacího období v průběhu roku",
  [completeDeclaration.id]: "Doplnění údajů o evidenci",
  [registerCompany.id]: "Údaje subjektu v účetních záznamech",
  [journalEntryBalance.id]: "Rovnost stran účetního zápisu",
  [post.id]: "Zaúčtování dokladu",
  [issue.id]: "Vystavení faktury",
  [receive.id]: "Evidence přijaté faktury",
  [settle.id]: "Přiřazení bankovní úhrady",
  [verifyBook.id]: "Ověření účetních záznamů",
} satisfies Record<WithSchema["id"], string>;

const implementations = (Object.keys(contracts) as (keyof typeof contracts)[]).map((symbol) => ({
  symbol,
  module: modules[symbol],
  ...contracts[symbol],
}));
for (const contract of implementations) {
  if (!("schema" in contract)) continue;
  const { schema, id, sources } = contract;
  legislation.add(schema, { id, sources });
  z.globalRegistry.add(schema, { "x-ontology": { kind: "contract", id, sources, definition: definitions[id] } });
}

const provisions = (Object.keys(law) as (keyof typeof law)[]).map((key) => {
  const source = law[key];
  return {
    key,
    ...source,
    declaration: `statutes/${source.id}.ts`,
    implementations: implementations
      .filter((contract) => contract.sources.some((ref) => ref === source))
      .map(({ symbol, module, id }) => ({ symbol, module, id })),
  };
});

const instruments = new Map<string, ReturnType<typeof instrument>>();
for (const p of provisions) {
  const act = instruments.get(p.id) ?? instrument(p.id, p.title, p);
  if (
    p.supportedSince &&
    (!act.supportedSince || p.supportedSince.localeCompare(act.supportedSince, "en", { numeric: true }) < 0)
  ) {
    act.supportedSince = p.supportedSince;
  }
  instruments.set(p.id, act);
}

export const catalog = {
  profile,
  inventory,
  standards,
  instruments: [...instruments.values(), ...inventory],
  provisions,
};

type Entities = {
  changeSet: ChangeSet;
  operation: WorkOperation;
  artifact: Artifact;
  recognition: { file: string; classification?: RecognitionClassification; data?: RecognitionData };
  classification: RecognitionClassification;
  transcription: RecognitionData;
  evidence: EvidenceDocument;
  activity: Activity;
  businessLine: BusinessLine;
  contact: Contact;
  bankAccount: RegisteredBankAccount;
  purchaseLine: PurchaseLine;
  supporting: NonNullable<Book["supporting"]>[number];
  advanceTax: Extract<Entities["supporting"], { kind: "advance-tax" }>;
  final: Extract<Entities["supporting"], { kind: "final" }>;
  correction: Extract<Entities["supporting"], { kind: "correction" }>;
  advance: NonNullable<Book["advances"]>[number];
  subjectPeriod: SubjectPeriod;
  company: Book["company"];
  party: Sale["buyer"];
  purchase: NonNullable<Book["purchases"]>[number];
  invoice: Book["invoices"][number];
  item: Book["invoices"][number]["items"][number];
  tax: Book["invoices"][number]["tax"];
  claim: Book["invoices"][number]["claim"];
  movement: Book["receipts"][number];
  allocation: Book["receipts"][number]["allocation"];
  entry: Book["invoices"][number]["entry"];
  line: Book["invoices"][number]["entry"]["lines"][number];
  account: Book["invoices"][number]["entry"]["lines"][number]["accountId"];
  period: Book["invoices"][number]["entry"]["period"];
};
type Relation = {
  [K in keyof Entities]: readonly [K, keyof Entities[K], "0..1" | "0..*" | "1" | "1..*" | "2..*", keyof Entities];
}[keyof Entities];

/** JSON-serializable projection of the contract dependencies and typed links within one book. */
export const ontology = {
  profile,
  businessRegimes,
  relations: [
    ["changeSet", "sources", "0..*", "evidence"],
    ["changeSet", "operations", "0..*", "operation"],
    ["operation", "dependsOn", "0..*", "operation"],
    ["evidence", "links", "0..*", "activity"],
    ["evidence", "links", "0..1", "invoice"],
    ["evidence", "links", "0..1", "purchase"],
    ["evidence", "links", "0..1", "advance"],
    ["evidence", "links", "0..1", "supporting"],
    ["evidence", "files", "0..*", "artifact"],
    ["evidence", "attachedTo", "0..1", "purchase"],
    ["evidence", "attachedTo", "0..1", "advance"],
    ["evidence", "attachedTo", "0..1", "supporting"],
    ["recognition", "file", "1", "artifact"],
    ["recognition", "classification", "0..1", "classification"],
    ["recognition", "data", "0..1", "transcription"],
    ["evidence", "generatedFrom", "0..1", "activity"],
    ["activity", "lines", "1..*", "businessLine"],
    ["businessLine", "from", "0..1", "businessLine"],
    ["party", "contactId", "0..1", "contact"],
    ["contact", "bankAccounts", "0..*", "bankAccount"],
    ["invoice", "bankAccountId", "0..1", "bankAccount"],
    ["purchase", "bankAccountId", "0..1", "bankAccount"],
    ["advance", "bankAccountId", "0..1", "bankAccount"],
    ["supporting", "bankAccountId", "0..1", "bankAccount"],
    ["purchase", "lines", "0..*", "purchaseLine"],
    ["advanceTax", "originalId", "1", "advance"],
    ["final", "advanceIds", "1..*", "advanceTax"],
    ["correction", "originalId", "0..1", "invoice"],
    ["correction", "originalId", "0..1", "purchase"],
    ["supporting", "party", "1", "party"],
    ["supporting", "company", "1", "company"],
    ["advance", "company", "1", "company"],
    ["advance", "party", "1", "party"],
    ["company", "periods", "1..*", "subjectPeriod"],
    ["purchase", "recipient", "1", "company"],
    ["purchase", "supplier", "1", "party"],
    ["purchase", "tax", "1", "tax"],
    ["invoice", "issuer", "1", "company"],
    ["invoice", "buyer", "1", "party"],
    ["invoice", "items", "1..*", "item"],
    ["item", "tax", "1", "tax"],
    ["invoice", "tax", "1", "tax"],
    ["invoice", "claim", "1", "claim"],
    ["invoice", "entry", "1", "entry"],
    ["claim", "invoiceId", "1", "invoice"],
    ["movement", "invoiceId", "1", "invoice"],
    ["movement", "entry", "1", "entry"],
    ["movement", "allocation", "1", "allocation"],
    ["allocation", "movementId", "1", "movement"],
    ["allocation", "claimId", "1", "claim"],
    ["entry", "lines", "2..*", "line"],
    ["entry", "period", "1", "period"],
    ["line", "accountId", "1", "account"],
  ] satisfies Relation[],
  rules: implementations.map(({ id, sources, symbol, module }) => ({ id, sources, symbol, module })),
  dependencies: {
    [simulate.id]: [
      processEvidence.id,
      saveContact.id,
      issue.id,
      receive.id,
      recordAdvance.id,
      recordDocument.id,
      settle.id,
    ],
    [processEvidence.id]: [registerEvent.id],
    [openBusiness.id]: [identifySubject.id, businessPeriods.id, declarationRequirements.id],
    [identifySubject.id]: [taxIdentification.id],
    [registerCompany.id]: [identifySubject.id, businessPeriods.id, declarationRequirements.id],
    [businessPeriods.id]: [declarationRequirements.id],
    [completeDeclaration.id]: [businessPeriods.id],
    [updateVatHistory.id]: [businessPeriods.id, registerCompany.id],
    [incomeBasis.id]: [businessPeriods.id],
    [domesticSaleTax.id]: [calculateVat.id],
    [projectBook.id]: [businessPeriods.id, journal.id, receivables.id],
    [incomeRecords.id]: [incomeBasis.id, projectBook.id],
    [receive.id]: [registerCompany.id, domesticSaleTax.id],
    [post.id]: [journalEntryBalance.id],
    [issue.id]: [
      documentRegistration.id,
      registerCompany.id,
      supplyTiming.id,
      domesticSaleTax.id,
      invoicePayable.id,
      post.id,
    ],
    [settle.id]: [applyCredit.id, post.id],
    [recordAdvance.id]: [registerCompany.id, documentRegistration.id],
    [recordDocument.id]: [
      registerCompany.id,
      documentRegistration.id,
      calculateVat.id,
      finalAdvanceBase.id,
      supplyTiming.id,
    ],
    [verifyBook.id]: [recordDocument.id, registerCompany.id, recordAdvance.id, issue.id, receive.id, settle.id],
    [totals.id]: [receivables.id],
  },
  pending: { signatureEvidence: [law.signatures, law.document, law.posting], corrections: [law.corrections] },
} as const;
