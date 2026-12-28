import { workTables, upgradeWork, direct, human, saveRevision, RecognitionRow } from "./workTables.js";
import { queueRecognition } from "./recognition.js";
import { commandResult, evidenceContext, evidenceEffect, simulate, WorkCommand } from "@open-accounting/ontology";
import { randomUUID } from "node:crypto";
import { defineEntity, p, LockMode, type InferEntity } from "@mikro-orm/core";
import { MikroORM, type EntityManager } from "@mikro-orm/mariadb";
import {
  execute,
  processEvidence,
  evidenceTranscriptions,
  EvidenceAction,
  emptyEvidence,
  type EvidenceEntry,
  type EvidenceState,
  type RecognitionData,
  issue,
  Sale,
  saveContact,
  documentRows,
  type ContactInput,
  type SupportingDocument,
  profile,
  openBusiness,
  completeDeclaration,
  declarationRequirements,
  updateVatHistory,
  Dic,
  documentRegistration,
  parseContract,
  type NewCompany,
  type Book,
  Company,
  type Invoice,
  type Advance,
  NumberSeries,
  defaultSeries,
  type ReceivedInvoice,
  type Settlement,
} from "@open-accounting/ontology";
import type { CompanyLookup } from "./ares.js";
import { confirmedCompany, InitialSubject, Onboarding } from "./onboarding.js";
import { z } from "zod";
import type { Context, Mutation, Session, Workspace, DocumentSettings, Upload, FileInfo } from "./api.js";
import { createHash } from "node:crypto";
import { RendererBusy, renderTemplate } from "./templates.js";
async function processTemplate(bytes: Buffer, invoice?: Invoice) {
  try {
    return await renderTemplate(bytes, invoice);
  } catch (e) {
    if (e instanceof RendererBusy) throw new HttpError(503, "renderer-busy");
    throw new HttpError(422, "invalid-template");
  }
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export function check(value: unknown, status: number, error: string): asserts value {
  if (!value) throw new HttpError(status, error);
}
const id = () => p.string().length(64).primary();
const when = () => p.bigint("number");
export const User = defineEntity({
  name: "AccountUser",
  properties: {
    id: id(),
    email: p.string().length(254).unique(),
    firstName: p.string().length(80).nullable(),
    lastName: p.string().length(80).nullable(),
    created: when(),
  },
});
export type Account = InferEntity<typeof User>;
const user = () => p.manyToOne(User).mapToPk();
export const Key = defineEntity({
  name: "Passkey",
  properties: {
    id: id(),
    user: user(),
    credential: p.text(),
    publicKey: p.text(),
    counter: when(),
    created: when(),
  },
});
export const Ticket = defineEntity({
  name: "AuthTicket",
  properties: {
    id: id(),
    purpose: p.string(),
    expires: when().index(),
    attempts: p.integer(),
    email: p.string(),
    challenge: p.string(),
    owner: p.string(),
    binding: p.string(),
  },
});
export const Recovery = defineEntity({
  name: "AccountRecovery",
  properties: {
    id: id(),
    user: user().unique(),
    readyAt: when(),
    expires: when(),
    approved: p.boolean(),
  },
});
export const Code = defineEntity({ name: "RecoveryCode", properties: { id: id(), user: user() } });
export const AuthSession = defineEntity({
  name: "AuthSession",
  tableName: "login_session", // Keep existing sessions across the terminology change.
  properties: {
    id: id(),
    user: user(),
    expires: when(),
    activeUntil: when(),
  },
});
export const Subject = defineEntity({
  name: "Subject",
  properties: {
    id: id(),
    identity: p.json<Company & { documents?: DocumentSettings }>(),
    year: p.string().length(4),
  },
});
export const Membership = defineEntity({
  name: "Membership",
  properties: {
    user: user().primary(),
    subject: p.manyToOne(Subject).mapToPk().primary(),
    role: p.enum(["owner", "accountant", "reader"] as const),
  },
});
export const ContactRow = defineEntity({
  name: "AddressContact",
  properties: {
    id: id(),
    subject: p.manyToOne(Subject).mapToPk(),
    details: p.json<ContactInput>(),
  },
});
export const FileRow = defineEntity({
  name: "DocumentFile",
  properties: {
    id: id(),
    subject: p.manyToOne(Subject).mapToPk(),
    source: p.string().length(100).nullable(),
    name: p.string().length(128),
    size: p.integer(),
    contents: p.blob().columnType("mediumblob"),
  },
});
export const EvidenceRow = defineEntity({
  name: "EvidenceEvent",
  properties: {
    seq: p.integer().primary().autoincrement(),
    subject: p.manyToOne(Subject).mapToPk(),
    user: user(),
    created: when(),
    request: p.string().length(64),
    action: p.json<EvidenceEntry["action"]>(),
  },
  uniques: [{ properties: ["subject", "request"] }],
});
export const RecordRow = defineEntity({
  name: "BookRecord",
  properties: {
    seq: p.integer().primary().autoincrement(),
    user: user(),
    subject: p.manyToOne(Subject).mapToPk(),
    created: when(),
    request: p.string().length(80),
    source: p.string().length(100),
    payload: p.text(),
    result: p.json<Invoice | ReceivedInvoice | Settlement | Advance | SupportingDocument>(),
  },
  uniques: [{ properties: ["subject", "request"] }, { properties: ["subject", "source"] }],
});

export async function connect(url: string) {
  const dsn = new URL(url);
  check(dsn.protocol === "mariadb:" && !!dsn.pathname.slice(1), 500, "invalid-database-url");
  return MikroORM.init({
    host: dsn.hostname,
    port: Number(dsn.port || 3306),
    dbName: dsn.pathname.slice(1),
    user: decodeURIComponent(dsn.username),
    password: decodeURIComponent(dsn.password),
    charset: "utf8mb4",
    entities: [
      User,
      Key,
      Ticket,
      Code,
      Recovery,
      AuthSession,
      Subject,
      Membership,
      RecordRow,
      FileRow,
      ContactRow,
      EvidenceRow,
      ...workTables,
    ],
  });
}
export type Database = Awaited<ReturnType<typeof connect>>;

// Additive upgrade for databases initialized before the profile wizard.
export async function upgradeProfiles(db: Database) {
  await db.em.fork().execute(`ALTER TABLE account_user
    ADD COLUMN IF NOT EXISTS first_name VARCHAR(80) NULL,
    ADD COLUMN IF NOT EXISTS last_name VARCHAR(80) NULL`);
  const em = db.em.fork();
  await upgradeWork(em);
  await em.execute(`CREATE TABLE IF NOT EXISTS evidence_event (
 seq int AUTO_INCREMENT PRIMARY KEY,subject_id varchar(64) NOT NULL,user_id varchar(64) NOT NULL, created bigint NOT NULL, request varchar(64) NOT NULL, action json NOT NULL,
 FOREIGN KEY(subject_id) REFERENCES subject(id), FOREIGN KEY(user_id) REFERENCES account_user(id), UNIQUE(subject_id,request)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await em.execute(`CREATE TABLE IF NOT EXISTS address_contact (
 id varchar(64) PRIMARY KEY, subject_id varchar(64) NOT NULL, details json NOT NULL,
 FOREIGN KEY(subject_id) REFERENCES subject(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await em.execute(`CREATE TABLE IF NOT EXISTS document_file (
 id varchar(64) PRIMARY KEY, subject_id varchar(64) NOT NULL, source varchar(100) NULL,
 name varchar(128) NOT NULL, size int NOT NULL,contents mediumblob NOT NULL,
 FOREIGN KEY(subject_id) REFERENCES subject(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await backfillReceivedFiles(em);
}
export type EM = EntityManager;
// Keep the bytes in document_file. A legacy attachment has no uploader metadata.
// The record's account satisfies the FK, while replay identifies the migration as the actor.
export async function backfillReceivedFiles(em: EM) {
  await em.execute(
    `INSERT INTO evidence_event (subject_id, user_id, created, request, action)
     SELECT f.subject_id, r.user_id, ?, f.id,
       JSON_OBJECT('type', 'upload', 'origin', 'backfill', 'record', f.source,
         'file', JSON_OBJECT('id', f.id, 'name', f.name, 'size', f.size, 'sha256', SHA2(f.contents, 256)))
     FROM document_file f
     JOIN book_record r ON r.subject_id = f.subject_id AND r.source = f.source
     LEFT JOIN evidence_event e ON e.subject_id = f.subject_id AND e.request = f.id
     WHERE f.source IS NOT NULL AND f.source <> 'intake' AND e.seq IS NULL
       AND (JSON_UNQUOTE(JSON_EXTRACT(r.result, '$.direction')) = 'received'
         OR JSON_TYPE(JSON_EXTRACT(r.result, '$.supplier')) = 'OBJECT')
     ORDER BY r.seq, f.id`,
    [Date.now()],
  );
}
export const lock = { lockMode: LockMode.PESSIMISTIC_WRITE } as const;
const year = profile.from.slice(0, 4);
function context(unit: InferEntity<typeof Subject>, role: Context["role"]): Context {
  const { name, kind, ico } = unit.identity;
  return { id: unit.id, name, role, kind: kind ?? "company", ico, year: unit.year };
}
export async function session(em: EM, account: Account): Promise<Session> {
  const grants = await em.find(Membership, { user: account.id });
  const units = await em.find(Subject, { id: { $in: grants.map((g) => g.subject) } });
  return {
    username: account.email,
    profile:
      account.firstName && account.lastName ? { firstName: account.firstName, lastName: account.lastName } : null,
    companies: units
      .map((u) => context(u, grants.find((g) => g.subject === u.id)!.role))
      .sort((a, b) => a.name.localeCompare(b.name, "cs")),
  };
}

export async function onboard(em: EM, account: Account, raw: unknown, lookup: CompanyLookup) {
  const input = parseContract(Onboarding, raw, (path) => (path[0] === "company" ? openBusiness.id : undefined));
  if (input.company) input.company = await confirmedCompany(input.company, lookup, "/company");
  return em.transactional(async (tx) => {
    const user = await tx.findOneOrFail(User, { id: account.id }, { ...lock, refresh: true });
    check(!user.firstName && !user.lastName, 409, "already-onboarded");
    const hasSubject = (await tx.count(Membership, { user: user.id })) > 0;
    // Accounts with memberships predating profiles keep their books.
    check(hasSubject ? !input.company : !!input.company, 409, "subject-state-changed");
    user.firstName = input.profile.firstName;
    user.lastName = input.profile.lastName;
    if (input.company) await persistSubject(tx, user, input.company);
    return session(tx, user);
  });
}
export async function createSubject(em: EM, account: Account, raw: unknown, lookup: CompanyLookup) {
  const input = parseContract(InitialSubject, raw, openBusiness.id);
  return persistSubject(em, account, await confirmedCompany(input, lookup, ""));
}
async function persistSubject(em: EM, account: Account, identity: NewCompany) {
  const unit = em.create(Subject, { id: randomUUID(), identity, year });
  em.create(Membership, { subject: unit.id, user: account.id, role: "owner" });
  await em.flush();
  direct(em, account, unit.id, "company", unit.id, null, identity);
  await em.flush();
  return context(unit, "owner");
}
async function changeSettings(em: EM, account: Account, subject: string, update: (book: Book) => Company) {
  return em.transactional(async (tx) => {
    const current = await workspace(tx, account, subject, true);
    check(current.role === "owner", 403, "owner-required");
    const unit = await tx.findOneOrFail(Subject, { id: subject });
    const company = update(current.book);
    direct(tx, account, subject, "company", subject, current.book.company, company);
    unit.identity = { ...company, documents: current.documents };
    return { ...current, book: { ...current.book, company } };
  });
}
const Documents = z
  .object({ series: NumberSeries, layout: z.enum(["classic", "modern"]), templateId: z.uuid().optional() })
  .strict();
export function updateDocuments(em: EM, account: Account, subject: string, input: unknown) {
  return em.transactional(async (tx) => {
    const current = await workspace(tx, account, subject, true);
    check(current.role === "owner", 403, "owner-required");
    const patch = parseContract(
      z.union([Documents, Documents.pick({ series: true }), Documents.omit({ series: true })]),
      input,
      (path) => (path[0] === "series" ? "cz.document.number" : undefined),
    );
    const unit = await tx.findOneOrFail(Subject, { id: subject });
    // Change just the selected tab under the same lock as the other subject preferences.
    const documents: DocumentSettings =
      "layout" in patch
        ? { series: current.documents.series, ...patch }
        : { ...current.documents, series: patch.series };
    if (documents.templateId)
      check(
        current.files.some((f) => f.id === documents.templateId && f.source === null),
        422,
        "unknown-template",
      );
    direct(tx, account, subject, "settings", subject, current.documents, documents);
    unit.identity = { ...current.book.company, documents };
    return { ...current, documents };
  });
}
export function updateRegistration(em: EM, account: Account, subject: string, input: unknown) {
  return changeSettings(em, account, subject, ({ company }) => {
    const registry = parseContract(documentRegistration.schema, input, documentRegistration.id);
    documentRegistration.run(registry, company.kind ?? "company");
    return { ...company, registry };
  });
}

export function declare(em: EM, account: Account, subject: string, input: unknown) {
  return changeSettings(em, account, subject, ({ company }) => ({
    ...company,
    periods: completeDeclaration.run(company, input),
  }));
}

export async function changeVat(em: EM, account: Account, subject: string, input: unknown, lookup: CompanyLookup) {
  // Resolve a newly assigned DIČ outside the write transaction. The locked
  // operation checks membership and the original VAT history again on save.
  const reader = em.fork();
  const grant = await reader.findOne(Membership, { user: account.id, subject });
  check(grant?.role === "owner", 403, "owner-required");
  const change = parseContract(updateVatHistory.schema, input, updateVatHistory.id);
  const { identity } = await reader.findOneOrFail(Subject, { id: subject });
  let confirmedDic: string | undefined;
  const kind = identity.kind ?? "company";
  if (
    !identity.dic &&
    declarationRequirements.run(
      kind,
      identity.periods?.[0]?.regime,
      change.periods.map((p) => p.vatStatus),
    ).requireDic
  ) {
    const match = await lookup(identity.ico);
    const dic = Dic.safeParse(match.dic);
    check(match.ico === identity.ico && match.kind === kind && !match.inactive && dic.success, 422, "missing-vat-dic");
    confirmedDic = dic.data;
  }
  return changeSettings(em, account, subject, (book) => updateVatHistory.run(book, change, confirmedDic));
}
export async function subjectAccess(em: EM, account: Account, subject: string, writing = false) {
  const grant = await em.findOne(Membership, { user: account.id, subject }, writing ? lock : {});
  check(grant, 403, "company-access-denied");
  if (writing) check(grant.role !== "reader", 403, "write-access-denied");
  const unit = await em.findOneOrFail(Subject, { id: subject }, writing ? lock : {});
  return { role: grant.role, unit };
}
export async function workspace(em: EM, account: Account, subject: string, writing = false): Promise<Workspace> {
  const { role, unit } = await subjectAccess(em, account, subject, writing);
  const rows = await em.find(RecordRow, { subject }, { orderBy: { seq: "asc" } });
  const supporting: SupportingDocument[] = [];
  const advances: Advance[] = [];
  const invoices: Invoice[] = [],
    receipts: Settlement[] = [],
    purchases: ReceivedInvoice[] = [];
  for (const { result } of rows) {
    if ("referenceNumbers" in result) supporting.push(result);
    else if ("direction" in result) advances.push(result);
    else if ("supplier" in result) purchases.push(result);
    else if ("reference" in result) receipts.push(result);
    else invoices.push(result);
  }
  // Keep mutable preferences out of the trading identity frozen on each document.
  const { documents = { series: defaultSeries(), layout: "classic" }, ...company } = unit.identity;
  const contacts = (await em.find(ContactRow, { subject })).map(({ id, details }) => ({ ...details, id }));
  const files = (
    await em.find(
      FileRow,
      { subject, $or: [{ source: null }, { source: { $nin: ["intake"] } }] },
      { fields: ["id", "name", "size", "source"] },
    )
  ).map(({ id, name, size, source }) => ({ id, name, size, source: source ?? null }));
  return {
    role,
    documents,
    contacts,
    files,
    book: { company, invoices, receipts, purchases, advances, supporting },
  };
}
export async function apply(
  em: EM,
  account: Account,
  subject: string,
  { command, requestId, pdf, supplyId, evidenceId }: Mutation,
): Promise<Workspace> {
  check(typeof requestId === "string" && /^[\w-]{8,80}$/.test(requestId), 400, "invalid-request-id");
  return em.transactional(async (tx) => {
    const current = await workspace(tx, account, subject, true);
    if (evidenceId !== undefined) {
      parseContract(z.uuid(), evidenceId);
      check(pdf === undefined && supplyId === undefined && command?.type !== "settle", 422, "document-link");
    }
    const uploaded = pdf !== undefined ? readUpload(pdf, "pdf") : null;
    const digest = uploaded && createHash("sha256").update(uploaded.contents).digest("hex");
    const sourceSupply = supplyId === undefined ? undefined : parseContract(z.uuid(), supplyId);
    const payload = uploaded
      ? JSON.stringify({
          command,
          sourceSupply,
          name: uploaded.name,
          digest,
        })
      : JSON.stringify(evidenceId ? { command, evidenceId } : sourceSupply ? { command, sourceSupply } : command);
    check(typeof payload === "string" && Buffer.byteLength(payload) <= 65000, 413, "body-too-large");
    const old = await tx.findOne(RecordRow, { subject, request: requestId });
    if (old) {
      check(old.user === account.id && old.payload === payload, 409, "request-id-reused");
      return current;
    }
    const persistRecord = (result: ReturnType<typeof commandResult>) =>
      tx.create(RecordRow, {
        created: Date.now(),
        subject,
        user: account.id,
        request: requestId,
        source: result.id,
        payload,
        result,
      });
    if (evidenceId) {
      // Immediate and staged saves use the same financial operation and ordinary evidence link.
      // Keep the original file in intake and persist both effects under one request/transaction.
      const id = randomUUID();
      const actor = human(account);
      const operation = parseContract(WorkCommand, { type: command?.type, data: command?.data, evidenceId });
      const change = { title: operation.type, sources: [evidenceId], operations: [{ id, command: operation }] };
      const evidence = await readEvidence(tx, subject, current.book);
      const trial = simulate.run({ ...current, evidence }, change, account.id, Date.now());
      persistRecord(trial.records[0].result);
      for (const entry of trial.entries)
        tx.create(EvidenceRow, { subject, user: account.id, request: entry.id, created: entry.at, action: entry.action });
      saveRevision(tx, subject, id, actor, "committed", {
        author: actor,
        immediate: true,
        change,
        preview: trial.preview,
      });
      return { ...current, book: trial.state.book };
    }
    const book: Book = execute(current.book, command);
    const result = commandResult(book, command.type);
    if (!("reference" in result)) {
      const party = "party" in result ? result.party : "buyer" in result ? result.buyer : result.supplier;
      if (party.contactId)
        check(
          current.contacts.some((c) => c.id === party.contactId),
          422,
          "unknown-contact",
        );
    }
    let attachment: FileInfo | undefined;
    if (uploaded) {
      check("supplier" in result || ("direction" in result && result.direction === "received"), 422, "received-only");
      attachment = persistFile(tx, subject, result.id, uploaded);
    }
    direct(
      tx,
      account,
      subject,
      command.type,
      result.id,
      null,
      {
        record: result,
        supplyId: sourceSupply,
        file: attachment,
      },
      undefined,
      parseContract(WorkCommand, {
        type: command.type,
        data: command.data,
        ...(sourceSupply && { supplyId: sourceSupply }),
      }),
    );
    if (sourceSupply || attachment) {
      let state = await readEvidence(tx, subject, current.book);
      if (sourceSupply) {
        check(command.type === "issue" || command.type === "receive", 422, "document-link");
        state = appendEvidence(tx, account, subject, book, state, randomUUID(), {
          type: "invoice",
          supply: sourceSupply,
          record: result.id,
        });
      }
      if (attachment && digest) appendReceived(tx, account, subject, book, state, attachment, digest);
    }
    persistRecord(result);
    return { ...current, book, files: attachment ? [...current.files, attachment] : current.files };
  });
}

export function putContact(em: EM, account: Account, subject: string, input: unknown) {
  return em.transactional(async (tx) => {
    const state = await workspace(tx, account, subject, true);
    const { id, contact } = parseContract(z.object({ id: z.uuid().optional(), contact: z.unknown() }).strict(), input);
    const details = saveContact.run(state.contacts, contact as ContactInput, id);
    const key = id ?? randomUUID();
    if (id) {
      const row = await tx.findOne(ContactRow, { subject, id });
      check(row, 404, "unknown-contact");
      row.details = details;
    } else tx.create(ContactRow, { id: key, subject, details });
    direct(
      tx,
      account,
      subject,
      "contact",
      key,
      state.contacts.find((c) => c.id === key) ?? null,
      {
        id: key,
        ...details,
      },
      undefined,
      { type: "contact", id, data: details },
    );
    return { ...state, contacts: [...state.contacts.filter((c) => c.id !== key), { id: key, ...details }] };
  });
}
const fileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .regex(/^[^\\/\x00-\x1f]+$/),
  base64: z.string().min(4).max(7_000_000),
});
function readUpload(input: Upload, kind: "zip" | "pdf") {
  const { name, base64 } = parseContract(fileSchema, input);
  const contents = Buffer.from(base64, "base64");
  check(contents.length <= (kind === "pdf" ? 5 : 2) * 1024 * 1024, 413, "body-too-large");
  check(name.toLowerCase().endsWith("." + kind) && contents.toString("base64") === base64, 422, "invalid-upload");
  if (kind === "pdf")
    check(
      /^%PDF-[12]\.\d/.test(contents.subarray(0, 8).toString("ascii")) && contents.subarray(-1024).includes("%%EOF"),
      422,
      "invalid-pdf",
    );
  return { name, contents };
}
function persistFile(tx: EM, subject: string, source: string | null, file: ReturnType<typeof readUpload>): FileInfo {
  const info = { id: randomUUID(), source, name: file.name, size: file.contents.length };
  tx.create(FileRow, { ...info, subject, contents: file.contents });
  if (source !== null) queueRecognition(tx, subject, info.id);
  return info;
}
export function attach(em: EM, account: Account, subject: string, input: unknown) {
  return em.transactional(async (tx) => {
    const ws = await workspace(tx, account, subject, true);
    const { source, upload } = parseContract(
      z.object({ source: z.string().min(1).max(100).nullable(), upload: fileSchema }).strict(),
      input,
    );
    if (source === null) check(ws.role === "owner", 403, "owner-required");
    else
      check(
        documentRows(ws.book).some((d) => d.id === source && d.direction === "received"),
        422,
        "received-only",
      );
    const file = readUpload(upload, source === null ? "zip" : "pdf");
    if (source === null) await processTemplate(file.contents);
    const info = persistFile(tx, subject, source, file);
    if (source !== null) {
      const state = await readEvidence(tx, subject, ws.book);
      const digest = createHash("sha256").update(file.contents).digest("hex");
      appendReceived(tx, account, subject, ws.book, state, info, digest);
    }
    direct(tx, account, subject, "file", info.id, null, info);
    return { ...ws, files: [...ws.files, info] };
  });
}
export async function fetchFile(em: EM, account: Account, subject: string, id: string) {
  const member = await em.findOne(Membership, { subject, user: account.id });
  check(member, 403, "company-access-denied");
  const file = await em.findOne(FileRow, { id, subject });
  check(file, 404, "not-found");
  return file;
}
export async function previewTemplate(em: EM, account: Account, subject: string, id: string, invoiceId: string) {
  const file = await fetchFile(em, account, subject, id);
  check(file.source === null, 404, "unknown-template");
  const invoice = await em.findOne(RecordRow, { subject, source: invoiceId });
  check(invoice && "buyer" in invoice.result, 404, "not-found");
  return processTemplate(Buffer.from(file.contents), invoice.result);
}

const Example = z.strictObject({ issuer: Company, sale: Sale });
export async function previewExample(em: EM, account: Account, subject: string, id: string, input: unknown) {
  const member = await em.findOne(Membership, { subject, user: account.id });
  check(member?.role === "owner", 403, "owner-required");
  const { issuer, sale } = parseContract(Example, input);
  check(!sale.items || sale.items.length <= 100, 422, "invalid-template");
  const file = await em.findOne(FileRow, { subject, id, source: null });
  check(file, 404, "unknown-template");
  // Use the ordinary calculation contract with a disposable book. This never allocates a number or writes a record.
  const invoice = issue.run({ company: issuer, invoices: [], receipts: [] }, sale);
  return processTemplate(Buffer.from(file.contents), invoice);
}

export async function readEvidence(em: EM, subject: string, book: Book) {
  const rows = await em.find(EvidenceRow, { subject }, { orderBy: { seq: "asc" } });
  const entries = rows.map(({ request, user, created, action }) => ({
    id: request,
    actor: action.type === "upload" && action.origin === "backfill" ? "system:backfill" : user,
    at: created,
    action,
  }));
  const results = new Map<string, { at: number; data: RecognitionData }>();
  const pendingFiles: string[] = [];
  for (const { file, status, result } of await em.find(RecognitionRow, { subject })) {
    if (status === "queued" || status === "processing") pendingFiles.push(file);
    if (status === "recognized" && result?.status === "recognized") results.set(file, result);
  }
  const ctx = { ...evidenceContext(book), transcriptions: evidenceTranscriptions(entries, results) };
  const state = entries.reduce((s, entry) => processEvidence.run(s, entry, ctx), emptyEvidence());
  // Only new commands are gated. Historical entries must always be replayable.
  return pendingFiles.length ? { ...state, pendingFiles } : state;
}
export async function evidence(em: EM, account: Account, subject: string) {
  return em.transactional(async (tx) => {
    const { book } = await workspace(tx, account, subject);
    return readEvidence(tx, subject, book);
  });
}
function appendEvidence(
  tx: EM,
  account: Account,
  subject: string,
  book: Book,
  state: EvidenceState,
  request: string,
  action: EvidenceEntry["action"],
) {
  const created = Date.now();
  const result = processEvidence.run(
    state,
    { id: request, actor: account.id, at: created, action },
    evidenceContext(book),
  );
  tx.create(EvidenceRow, { subject, user: account.id, created, request, action });
  return result;
}
function appendReceived(
  tx: EM,
  account: Account,
  subject: string,
  book: Book,
  state: EvidenceState,
  { id, name, size, source }: FileInfo,
  sha256: string,
) {
  check(source && source !== "intake", 422, "received-only");
  appendEvidence(tx, account, subject, book, state, id, {
    type: "upload",
    record: source,
    file: { id, name, size, sha256 },
  });
}
const editEvidence = z.strictObject({ requestId: z.uuid(), revision: z.int().nonnegative(), action: EvidenceAction });
const intake = z.strictObject({ requestId: z.uuid(), upload: fileSchema.strict() });
export function changeEvidence(em: EM, account: Account, subject: string, input: unknown, upload = false) {
  return em.transactional(async (tx) => {
    const { book } = await workspace(tx, account, subject, true);
    const data = upload ? parseContract(intake, input) : parseContract(editEvidence, input);
    const state = await readEvidence(tx, subject, book);
    const previous = state.history.find((e) => e.id === data.requestId);
    let action: EvidenceEntry["action"];
    if ("upload" in data) {
      const { name, base64 } = data.upload;
      const contents = Buffer.from(base64, "base64");
      check(contents.length > 0 && contents.length <= 5 * 1024 * 1024, 413, "body-too-large");
      check(
        /\.(pdf|jpe?g|png|webp|heic|tiff?|isdocx?|xml|ndjson|jsonl|csv|txt|eml|docx|xlsx|odt|ods)$/i.test(name) &&
          contents.toString("base64") === base64,
        422,
        "invalid-upload",
      );
      const sha256 = createHash("sha256").update(contents).digest("hex");
      const id =
        previous?.action.type === "upload"
          ? previous.action.file.id
          : persistFile(tx, subject, "intake", { name, contents }).id;
      action = { type: "upload", file: { id, name, size: contents.length, sha256 } };
    } else action = data.action;
    if (previous) {
      check(
        previous.actor === account.id && JSON.stringify(previous.action) === JSON.stringify(action),
        409,
        "request-id-reused",
      );
      return state;
    }
    if ("revision" in data) check(data.revision === state.history.length, 409, "stale-evidence");
    const next = appendEvidence(tx, account, subject, book, state, data.requestId, action);
    if (action.type === "upload") next.pendingFiles = [...(state.pendingFiles ?? []), action.file.id];
    const effect = evidenceEffect(state, next, next.history.at(-1)!);
    direct(
      tx,
      account,
      subject,
      effect.kind,
      effect.target,
      null,
      null,
      effect,
      action.type === "upload" ? undefined : { type: "evidence", data: action },
    );
    return next;
  });
}
