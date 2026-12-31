import { workTables, upgradeWork, direct, human, saveRevision, RecognitionRow } from "./workTables.js";
import { loadSeriesHistory, versionSeries, legacySeriesByRecord } from "./numberSeriesHistory.js";
import { queueRecognition } from "./recognition.js";
import { checkNewContact } from "./contactRegistry.js";
import { commandResult, evidenceContext, evidenceEffect, simulate, WorkCommand } from "@open-accounting/ontology";
import { randomUUID } from "node:crypto";
import { defineEntity, p, raw, LockMode, type InferEntity } from "@mikro-orm/core";
import { MikroORM, type EntityManager } from "@mikro-orm/mariadb";
import {
  execute,
  processEvidence,
  evidenceTranscriptions,
  withoutRemovedEvidence,
  unresolvedAfterCorrection,
  EvidenceAction,
  emptyEvidence,
  type EvidenceEntry,
  type EvidenceState,
  type Observation,
  saveContact,
  BankAccounts,
  publishedBankAccounts,
  pinDocumentLinks,
  documentRows,
  type ContactInput,
  Contact,
  type EconomicSubject,
  registeredContact,
  type SupportingDocument,
  profile,
  openBusiness,
  completeDeclaration,
  declarationRequirements,
  updateVatHistory,
  periodsOf,
  VatSettings,
  Dic,
  documentRegistration,
  parseContract,
  type Book,
  Company,
  type Invoice,
  type Advance,
  NumberSeries,
  defaultSeries,
  defaultChartOfAccounts,
  defaultPostingDefaults,
  postingDefaultsSchema,
  PostingDefaults,
  defaultPostingPresets,
  additionalPostingPresets,
  pinNumberSeries,
  numberSeriesSnapshot,
  type ReceivedInvoice,
  type Settlement,
} from "@open-accounting/ontology";
import type { CompanyLookup } from "./ares.js";
import type { VatLookup } from "./vatRegistry.js";
import { confirmedCompany, SubjectInput, Onboarding } from "./onboarding.js";
import { z } from "zod";
import type { Context, Mutation, Session, Workspace, DocumentSettings, Upload, FileInfo } from "./api.js";
import { createHash } from "node:crypto";
import { layouts, isBuiltin, builtinTemplate } from "@open-accounting/render";
import { processTemplate } from "./template-document.js";
import { HttpError } from "./http-error.js";
export { HttpError };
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
    lastLoginAt: when().nullable().index(),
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
// Validate the VAT fields inside each period without restricting other identity or document settings.
const subjectVat = z.object({ periods: z.array(VatSettings).min(1) });
const vatSchema = JSON.stringify(z.toJSONSchema(subjectVat, { io: "input" }));
const vatCheck = {
  name: "subject_vat_filing_period",
  expression: `JSON_SCHEMA_VALID('${vatSchema}', identity)`,
};
export const Subject = defineEntity({
  name: "Subject",
  checks: [vatCheck],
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
export const EconomicSubjectRow = defineEntity({
  name: "EconomicSubject",
  properties: {
    id: id(),
    ico: p.string().length(8).unique(),
    dic: p.string().length(12).nullable().index(),
    registry: p.json<EconomicSubject["registry"]>(),
  },
});
export const ContactRow = defineEntity({
  name: "AddressContact",
  properties: {
    id: id(),
    subject: p.manyToOne(Subject).mapToPk(),
    economicSubject: p.manyToOne(EconomicSubjectRow).mapToPk().nullable(),
    details: p.json<Partial<Omit<Contact, "id">>>(),
    deletedAt: when().nullable(),
  },
});

// Linked entries own only private data. Preserve any legacy identities in existing records.
export function storedContact({ economicSubjectId, ...contact }: Omit<Contact, "id">) {
  const { people, bankAccounts, revision } = contact;
  return {
    economicSubject: economicSubjectId ?? null,
    details: economicSubjectId ? { people, bankAccounts, revision } : contact,
  };
}

export async function readContacts(em: EM, rows: InferEntity<typeof ContactRow>[]): Promise<Contact[]> {
  const ids = rows.flatMap((row) => row.economicSubject ? [row.economicSubject] : []);
  const subjects = ids.length ? await em.find(EconomicSubjectRow, { id: { $in: ids } }) : [];
  const byId = new Map(subjects.map((row) => [row.id, registeredContact(row)]));
  return rows.map(({ id, economicSubject, details }) => Contact.parse({
    ...details, ...(economicSubject && byId.get(economicSubject)), id, revision: details.revision ?? 1,
  }));
}
// Legacy PDFs use the record ID directly and participate in the evidence backfill.
// Keep new, invoice-only attachments outside that namespace even after an upgrade.
export const attachmentPrefix = "attachment:";
// The active source key is the register + number. Retire that key on deletion
// so the number is reusable without losing the saved document or retry identity.
export const removedRecordPrefix = "removed/";
export const activeRecords = { $not: { source: { $like: removedRecordPrefix + "%" } } };
export const FileRow = defineEntity({
  name: "DocumentFile",
  properties: {
    id: id(),
    subject: p.manyToOne(Subject).mapToPk(),
    source: p.string().length(100).nullable(),
    templateName: p.string().length(120).nullable(),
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
      EconomicSubjectRow,
      ContactRow,
      EvidenceRow,
      ...workTables,
    ],
  });
}
export type Database = Awaited<ReturnType<typeof connect>>;

// Additive upgrade for databases initialized before the profile wizard.
export async function upgradeProfiles(db: Database) {
  const em = db.em.fork();
  await upgradeVatPeriods(em);
  await em.execute(`ALTER TABLE account_user
    ADD COLUMN IF NOT EXISTS first_name VARCHAR(80) NULL,
    ADD COLUMN IF NOT EXISTS last_name VARCHAR(80) NULL,
    ADD COLUMN IF NOT EXISTS last_login_at BIGINT NULL,
    ADD INDEX IF NOT EXISTS account_user_last_login_at_index (last_login_at)`);
  // Registration signed the user in. Later logins were not recorded before this upgrade.
  await em.execute(`UPDATE account_user u SET last_login_at = u.created
    WHERE u.last_login_at IS NULL AND EXISTS (SELECT 1 FROM passkey k WHERE k.user_id = u.id)`);
  await upgradeWork(em);
  await em.execute(`CREATE TABLE IF NOT EXISTS evidence_event (
 seq int AUTO_INCREMENT PRIMARY KEY,subject_id varchar(64) NOT NULL,user_id varchar(64) NOT NULL, created bigint NOT NULL, request varchar(64) NOT NULL, action json NOT NULL,
 FOREIGN KEY(subject_id) REFERENCES subject(id), FOREIGN KEY(user_id) REFERENCES account_user(id), UNIQUE(subject_id,request)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await em.execute(`CREATE TABLE IF NOT EXISTS address_contact (
 id varchar(64) PRIMARY KEY, subject_id varchar(64) NOT NULL, details json NOT NULL,
 FOREIGN KEY(subject_id) REFERENCES subject(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await em.execute(`CREATE TABLE IF NOT EXISTS economic_subject (
 id varchar(64) PRIMARY KEY, ico varchar(8) NOT NULL UNIQUE, dic varchar(12) NULL, registry json NOT NULL,
 INDEX (dic)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await em.execute(`ALTER TABLE address_contact ADD COLUMN IF NOT EXISTS economic_subject_id varchar(64) NULL
    REFERENCES economic_subject(id)`);
  await em.execute(`ALTER TABLE address_contact ADD COLUMN IF NOT EXISTS deleted_at bigint NULL`);
  await em.execute(`CREATE TABLE IF NOT EXISTS document_file (
 id varchar(64) PRIMARY KEY, subject_id varchar(64) NOT NULL, source varchar(100) NULL,
 name varchar(128) NOT NULL, size int NOT NULL,contents mediumblob NOT NULL,
 FOREIGN KEY(subject_id) REFERENCES subject(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await em.execute("ALTER TABLE document_file ADD COLUMN IF NOT EXISTS template_name VARCHAR(120) NULL");
  await backfillReceivedFiles(em);
}
export type EM = EntityManager;

export async function upgradeVatPeriods(em: EM) {
  // Only the opening date was a placeholder. Later dates are recorded changes.
  await em.execute(`UPDATE subject SET identity = JSON_SET(identity, '$.periods[0].from', NULL)
    WHERE JSON_VALUE(identity, '$.periods[0].from') = CONCAT(year, '-01-01')`);
  const existing = await em.execute(
    `SELECT 1 FROM information_schema.TABLE_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'subject' AND CONSTRAINT_NAME = ?`,
    [vatCheck.name],
  );
  if (existing.length) return;

  await em.transactional(async (tx) => {
    const subjects = await tx.find(Subject, { [raw(vatCheck.expression)]: 0 }, lock);
    for (const unit of subjects) {
      const { identity } = unit;
      // Pre-wizard books have the implicit payer history supplied by periodsOf.
      const periods = identity.periods?.map((row) => row.vatStatus === "payer"
        ? { ...row, vatFilingPeriod: row.vatFilingPeriod ?? "monthly" }
        : row) ?? periodsOf(identity);
      subjectVat.parse({ periods });
      unit.identity = { ...identity, periods };
    }
  });
  await em.execute(`ALTER TABLE subject ADD CONSTRAINT ${vatCheck.name} CHECK (${vatCheck.expression})`);
}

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

export function defaultDocuments(): DocumentSettings {
  const postingPresets = defaultPostingPresets();
  return {
    series: defaultSeries().map((rule) => ({ ...rule, version: 1 })),
    chartOfAccounts: defaultChartOfAccounts(postingPresets),
    postingDefaults: defaultPostingDefaults(),
    postingPresets,
    postingPresetVersion: 2,
    layout: "classic",
  };
}

export function companyDocuments(stored?: DocumentSettings): DocumentSettings {
  if (!stored) return defaultDocuments();
  // Previously archived accounts stay out of pickers. Their full history is in the work log.
  const archived = stored.chartOfAccounts?.filter((a) => "archived" in a && a.archived);
  if (archived?.length) {
    const revisions = { ...stored.deletedLedgerAccountRevisions };
    for (const { code, revision } of archived) revisions[code] = revision;
    stored = { ...stored, chartOfAccounts: stored.chartOfAccounts.filter((a) => !archived.includes(a)),
      deletedLedgerAccountRevisions: revisions };
  }
  // Retire the automatic preset choices without resetting VAT, rounding or bank mappings.
  if (stored.postingDefaults && ("servicePresetId" in stored.postingDefaults || "goodsPresetId" in stored.postingDefaults)) {
    stored = { ...stored, postingDefaults: PostingDefaults.strip().parse(stored.postingDefaults) };
  }
  if (stored.postingPresetVersion === 2 && stored.chartOfAccounts && stored.postingDefaults) return stored;
  const postingPresets = stored.postingPresetVersion === 2 ? stored.postingPresets : upgradePresets(stored);
  const chartOfAccounts = stored.chartOfAccounts ?? defaultChartOfAccounts(postingPresets);
  const postingDefaults = stored.postingDefaults ?? defaultPostingDefaults();
  return { ...stored, chartOfAccounts, postingDefaults, postingPresets, postingPresetVersion: 2 };
}

// A legacy company can have an intentionally empty list. Preserve existing
// revisions and deletions, and add each new default only on this upgrade.
function upgradePresets(stored: DocumentSettings) {
  const active = stored.postingPresets?.map((p) => ({ ...p, direction: p.direction ?? "issued" }));
  const additions = active ? additionalPostingPresets().filter((candidate) =>
    !active.some((p) => p.id === candidate.id ||
      (p.direction === candidate.direction && p.name.toLocaleLowerCase("cs-CZ") === candidate.name.toLocaleLowerCase("cs-CZ"))),
  ) : defaultPostingPresets();
  return [...(active ?? []), ...additions];
}

async function prepareSubject(company: NonNullable<Onboarding["company"]>, lookup: CompanyLookup, vatLookup: VatLookup, prefix: "" | "/company") {
  const verified = await confirmedCompany(company, lookup, prefix);
  // Only prefill on creation, outside the write transaction. VAT group accounts
  // cannot be attributed to individual members, and an outage must not block setup.
  const result = verified.dic ? await vatLookup(verified.dic).catch(() => undefined) : undefined;
  const vat = result?.dic === verified.dic ? result : undefined;
  const bankAccounts = vat?.type === "payer" ? publishedBankAccounts(vat, randomUUID) : [];
  if ("periods" in verified) return { identity: verified, bankAccounts };

  const { declaration, ...identity } = verified;
  const settings = vat?.type === "payer" || vat?.type === "vat-group"
    ? { vatStatus: "payer", vatFilingPeriod: "monthly" } as const
    : { vatStatus: vat?.type === "identified-person" ? "identified-person" : "non-payer" } as const;
  const initial = openBusiness.run({ ...identity, periods: [{ from: null, ...declaration, ...settings }] });
  const vatReview: Company["vatReview"] = { source: vat ? "registry" : "fallback" };
  return { identity: { ...initial, vatReview }, bankAccounts };
}

export async function onboard(em: EM, account: Account, raw: unknown, lookup: CompanyLookup, vatLookup: VatLookup) {
  const input = parseContract(Onboarding, raw, (path) => (path[0] === "company" ? openBusiness.id : undefined));
  const subject = input.company && await prepareSubject(input.company, lookup, vatLookup, "/company");
  return em.transactional(async (tx) => {
    const user = await tx.findOneOrFail(User, { id: account.id }, { ...lock, refresh: true });
    check(!user.firstName && !user.lastName, 409, "already-onboarded");
    const hasSubject = (await tx.count(Membership, { user: user.id })) > 0;
    // Accounts with memberships predating profiles keep their books.
    check(hasSubject ? !subject : !!subject, 409, "subject-state-changed");
    user.firstName = input.profile.firstName;
    user.lastName = input.profile.lastName;
    if (subject) await persistSubject(tx, user, subject);
    return session(tx, user);
  });
}
export async function createSubject(em: EM, account: Account, raw: unknown, lookup: CompanyLookup, vatLookup: VatLookup) {
  const input = parseContract(SubjectInput, raw, openBusiness.id);
  return persistSubject(em, account, await prepareSubject(input, lookup, vatLookup, ""));
}
async function persistSubject(em: EM, account: Account, { identity, bankAccounts }: Awaited<ReturnType<typeof prepareSubject>>) {
  const documents = defaultDocuments();
  if (bankAccounts.length) documents.bankAccounts = bankAccounts;
  const unit = em.create(Subject, { id: randomUUID(), identity: { ...identity, documents }, year });
  em.create(Membership, { subject: unit.id, user: account.id, role: "owner" });
  await em.flush();
  direct(em, account, unit.id, "company", unit.id, null, identity);
  direct(em, account, unit.id, "settings", unit.id, null, documents);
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
  .object({ series: NumberSeries, layout: z.enum(layouts), templateId: z.uuid().optional() })
  .strict();
export function updateDocuments(em: EM, account: Account, subject: string, input: unknown) {
  return em.transactional(async (tx) => {
    const current = await workspace(tx, account, subject, true);
    check(current.role === "owner", 403, "owner-required");
    const patch = parseContract(
      z.union([
        Documents,
        Documents.pick({ series: true }).extend({
          previous: z.array(z.object({ id: z.string(), version: z.int().positive() })).max(100).optional(),
        }),
        Documents.omit({ series: true }),
        z.strictObject({ bankAccounts: BankAccounts }),
        z.strictObject({ postingDefaults: PostingDefaults }),
      ]),
      input,
      (path) => (path[0] === "series" ? "cz.document.number" : undefined),
    );
    const unit = await tx.findOneOrFail(Subject, { id: subject });
    // Change just the selected tab under the same lock as the other subject preferences.
    const { previous, ...changes } = { previous: undefined, ...patch };
    const documents: DocumentSettings = { ...current.documents, ...changes };
    const defaults = current.documents.postingDefaults;
    if ("postingDefaults" in patch) {
      check(patch.postingDefaults.revision === defaults.revision, 409, "posting-defaults-changed");
      const validated = parseContract(
        postingDefaultsSchema(documents.chartOfAccounts, documents.postingPresets, documents.bankAccounts ?? []),
        patch.postingDefaults,
      );
      documents.postingDefaults = { ...validated, revision: defaults.revision + 1 };
    }
    if ("bankAccounts" in patch) {
      const ids = new Set(patch.bankAccounts.map((a) => a.id));
      const mappings = Object.entries(defaults.bankAccounts);
      if (mappings.some(([id]) => !ids.has(id))) {
        documents.postingDefaults = {
          ...defaults, revision: defaults.revision + 1,
          bankAccounts: Object.fromEntries(mappings.filter(([id]) => ids.has(id))),
        };
      }
    }
    if ("series" in patch) {
      const active = current.documents.series;
      // The form replaces the entire ordered list, including any removed rules.
      if (previous) check(previous.length === active.length && previous.every(({ id, version }, i) =>
        active[i].id === id && active[i].version === version), 409, "series-changed");
      const byId = new Map(active.map((rule) => [rule.id, rule.version]));
      for (const rule of patch.series) {
        if (rule.version !== undefined) check(byId.get(rule.id) === rule.version, 409, "series-changed");
      }
      const adding = patch.series.some((rule) => !byId.has(rule.id));
      const versions = adding ? (await loadSeriesHistory(tx, subject, active)).versions : undefined;
      documents.series = versionSeries(active, patch.series, versions);
    }
    if ("layout" in patch && !patch.templateId) delete documents.templateId;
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
    !identity.dic && !change.dic &&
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
// A file belongs to its original upload. Other descriptions can reference it without owning it.
// The most recent review also accounts for restorations recorded by earlier versions.
export async function removedEvidence(em: EM, subject: string) {
  const rows = await em.execute<{ document: string; file: string | null }[]>(
    `SELECT e.request AS document, JSON_VALUE(e.action, '$.file.id') AS file
       FROM evidence_event e
       JOIN (
         SELECT JSON_VALUE(action, '$.document') AS document, MAX(seq) AS latest
           FROM evidence_event WHERE subject_id = ? AND JSON_VALUE(action, '$.type') = 'review'
           GROUP BY JSON_VALUE(action, '$.document')
       ) reviews ON reviews.document = e.request
       JOIN evidence_event r ON r.seq = reviews.latest
       WHERE e.subject_id = ? AND JSON_VALUE(r.action, '$.status') = 'archived'`,
    [subject, subject],
  );
  return {
    documents: new Set(rows.map(({ document }) => document)),
    files: new Set(rows.flatMap(({ file }) => file ? [file] : [])),
  };
}
export async function workspace(em: EM, account: Account, subject: string, writing = false): Promise<Workspace> {
  const { role, unit } = await subjectAccess(em, account, subject, writing);
  const rows = await em.find(RecordRow, { subject, ...activeRecords }, { orderBy: { seq: "asc" } });
  // Keep mutable preferences out of the trading identity frozen on each document.
  const { documents: stored, ...company } = unit.identity;
  const documents = companyDocuments(stored);
  if (writing && documents !== stored) unit.identity = { ...company, documents };
  const saved = parseContract(NumberSeries, documents.series, "cz.document.number");
  const legacy = rows.some(({ result }) =>
    "numberSeriesId" in result && result.numberSeriesId && !result.numberSeriesVersion);
  const history = legacy || (unit.identity.documents && saved.some((rule) => !rule.version))
    ? await loadSeriesHistory(em, subject, saved) : undefined;
  const series = history?.current ?? saved.map((rule) => ({ ...rule, version: rule.version ?? 1 }));
  const originalSeries = legacy && history ? await legacySeriesByRecord(em, subject, history) : undefined;
  const supporting: SupportingDocument[] = [];
  let issuedRecordOrder: string[] | undefined;
  const advances: Advance[] = [];
  const invoices: Invoice[] = [],
    receipts: Settlement[] = [],
    purchases: ReceivedInvoice[] = [];
  for (const row of rows) {
    let result = row.result;
    if (originalSeries && !("reference" in result) && result.numberSeriesId && !result.numberSeriesVersion) {
      const id = result.numberSeriesId;
      const rule = originalSeries.get(result.id)?.find((r) => r.id === id);
      if (rule) {
        const kind = "kind" in result ? result.kind : "direction" in result ? "advance" : "invoice";
        const before = { company, invoices, receipts, purchases, advances, supporting, issuedRecordOrder };
        // Project a copy only. Never rewrite a previously issued document when loading it.
        result = { ...result, ...numberSeriesSnapshot(before, rule, kind, result) };
      }
    }
    if ("direction" in result) {
      if ("referenceNumbers" in result) supporting.push(result);
      else advances.push(result);
      if (result.direction === "issued") {
        issuedRecordOrder ??= invoices.map((i) => i.id);
        issuedRecordOrder.push(result.id);
      }
    } else if ("supplier" in result) purchases.push({ ...result, revision: result.revision ?? row.created });
    else if ("reference" in result) receipts.push(result);
    else {
      invoices.push({ ...result, revision: result.revision ?? row.created });
      issuedRecordOrder?.push(result.id);
    }
  }
  const contacts = await readContacts(em, await em.find(ContactRow, { subject, deletedAt: null }));
  const files = (
    await em.find(
      FileRow,
      { subject, $or: [{ source: null }, { source: { $ne: "intake" }, $not: { source: { $like: attachmentPrefix + removedRecordPrefix + "%" } } }] },
      { fields: ["id", "name", "size", "source", "templateName"] },
    )
  ).map(({ id, name, size, source, templateName }): FileInfo => source?.startsWith(attachmentPrefix)
    ? { id, name, size, source: source.slice(attachmentPrefix.length), attachmentOnly: true }
    : { id, name, size, source: source ?? null, ...(templateName && { templateName }) });
  const removed = files.some((f) => f.source !== null) ? await removedEvidence(em, subject) : undefined;
  return {
    role,
    documents: { ...documents, series },
    contacts,
    files: removed ? files.filter((f) => !removed.files.has(f.id)) : files,
    book: { company, invoices, receipts, purchases, advances, supporting, issuedRecordOrder },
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
    const persistRecord = (result: ReturnType<typeof commandResult>) => {
      const created = Date.now();
      if ("buyer" in result || "supplier" in result) result.revision = created;
      tx.create(RecordRow, {
        created,
        subject,
        user: account.id,
        request: requestId,
        source: result.id,
        payload,
        result,
      });
    };
    if (evidenceId) {
      // Immediate and staged saves use the same financial operation and ordinary evidence link.
      // Keep the original file in intake and persist both effects under one request/transaction.
      const id = randomUUID();
      const actor = human(account);
      const operation = parseContract(WorkCommand, { type: command?.type, data: command?.data, evidenceId });
      const change = { title: operation.type, sources: [evidenceId], operations: [{ id, command: operation }] };
      const evidence = await readEvidence(tx, subject, current.book);
      const trial = simulate.run(
        {
          ...current, evidence, bankAccounts: current.documents.bankAccounts, series: current.documents.series,
          postingPresets: current.documents.postingPresets, postingDefaults: current.documents.postingDefaults,
        },
        change,
        account.id,
        Date.now(),
      );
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
    const book: Book = execute(current.book, command, current.documents.postingPresets, current.documents);
    const result = commandResult(book, command.type);
    if (!("reference" in result)) {
      pinNumberSeries(current.book, current.documents.series, command, result);
      const party = "party" in result ? result.party : "buyer" in result ? result.buyer : result.supplier;
      const direction = "direction" in result ? result.direction : "buyer" in result ? "issued" : "received";
      pinDocumentLinks(party, direction, result, current.contacts, current.documents.bankAccounts ?? []);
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
    if (sourceSupply || (attachment && !attachment.attachmentOnly)) {
      let state = await readEvidence(tx, subject, current.book);
      if (sourceSupply) {
        check(command.type === "issue" || command.type === "receive", 422, "document-link");
        state = appendEvidence(tx, account, subject, book, state, randomUUID(), {
          type: "invoice",
          supply: sourceSupply,
          record: result.id,
        });
      }
      if (attachment && !attachment.attachmentOnly && digest)
        appendReceived(tx, account, subject, book, state, attachment, digest);
    }
    persistRecord(result);
    return { ...current, book, files: attachment ? [...current.files, attachment] : current.files };
  });
}

export function putContact(em: EM, account: Account, subject: string, input: unknown) {
  return em.transactional(async (tx) => {
    const state = await workspace(tx, account, subject, true);
    const { id, contact, revision } = parseContract(
      z.strictObject({ id: z.uuid().optional(), revision: z.int().positive().optional(), contact: z.unknown() }), input,
    );
    const previous = state.contacts.find((c) => c.id === id);
    if (revision) check(previous?.revision === revision, 409, "stale-contact");
    const details = saveContact.run(state.contacts, contact as ContactInput, id);
    if (!previous) await checkNewContact(tx, details);
    const key = id ?? randomUUID();
    if (id) {
      const row = await tx.findOne(ContactRow, { subject, id, deletedAt: null });
      check(row, 404, "unknown-contact");
      row.details = storedContact(details).details;
    } else tx.create(ContactRow, { id: key, subject, ...storedContact(details) });
    direct(
      tx,
      account,
      subject,
      "contact",
      key,
      previous ?? null,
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
export function deleteContact(em: EM, account: Account, subject: string, contactId: string, input: unknown) {
  return em.transactional(async (tx) => {
    const state = await workspace(tx, account, subject, true);
    const id = parseContract(z.uuid(), contactId);
    const { revision } = parseContract(z.strictObject({ revision: z.int().positive() }), input);
    const previous = state.contacts.find((contact) => contact.id === id);
    check(previous, 404, "unknown-contact");
    check(previous.revision === revision, 409, "stale-contact");
    // Keep the address book row available to documents linked to a specific revision.
    tx.getReference(ContactRow, id).deletedAt = Date.now();
    direct(tx, account, subject, "contact-removed", id, previous, null);
    return { ...state, contacts: state.contacts.filter((contact) => contact.id !== id) };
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
function persistFile(
  tx: EM, subject: string, source: string | null, file: ReturnType<typeof readUpload>,
  templateName?: string,
): FileInfo {
  const info = { id: randomUUID(), source, name: file.name, size: file.contents.length, ...(templateName && { templateName }) };
  if (source?.startsWith("purchase/")) {
    tx.create(FileRow, { ...info, source: attachmentPrefix + source, subject, contents: file.contents });
    return { ...info, attachmentOnly: true };
  }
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
    const templateName = source === null ? (await processTemplate(file.contents)).templateName : undefined;
    const info = persistFile(tx, subject, source, file, templateName);
    if (source !== null && !info.attachmentOnly) {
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
  check(file && !file.source?.startsWith(attachmentPrefix + removedRecordPrefix), 404, "not-found");
  if (file.source !== null) check(!(await removedEvidence(em, subject)).files.has(id), 404, "not-found");
  return file;
}
export async function templateFile(em: EM, subject: string, id: string) {
  if (isBuiltin(id)) return builtinTemplate(id);
  const file = await em.findOne(FileRow, { subject, id, source: null });
  check(file, 404, "unknown-template");
  return file.contents;
}

export async function readEvidence(em: EM, subject: string, book: Book) {
  const rows = await em.find(EvidenceRow, { subject }, { orderBy: { seq: "asc" } });
  const entries = rows.map(({ request, user, created, action }) => ({
    id: request,
    actor: action.type === "upload" && action.origin === "backfill" ? "system:backfill" : user,
    at: created,
    action,
  }));
  const results = new Map<string, { at: number; data: Observation }>();
  const differences = new Map<string, string[]>();
  const pendingFiles: string[] = [];
  for (const { file, status, result } of await em.find(RecognitionRow, { subject })) {
    if (status === "queued" || status === "processing") pendingFiles.push(file);
    if (status !== "recognized" || result?.status !== "recognized") continue;
    if (!result.comparison) {
      results.set(file, result);
      continue;
    }
    const { consensus, differences: issues } = result.comparison;
    // Keep an aligned slot even for a missing row. A user must supply its description or remove it.
    const { lines, ...header } = consensus;
    const data: Observation = { kind: "unknown", ...header };
    if (lines) data.lines = lines.map((line) => ({ description: "", ...line }));
    results.set(file, { at: result.at, data });
    if (issues.length) differences.set(file, issues.map((issue) => issue.path));
  }
  const ctx = { ...evidenceContext(book), transcriptions: evidenceTranscriptions(entries, results), replay: true };
  const open = new Map<string, string[]>();
  let state = emptyEvidence();
  for (const entry of entries) {
    state = processEvidence.run(state, entry, ctx);
    const { action } = entry;
    if (action.type === "upload") {
      const paths = differences.get(action.file.id);
      if (!paths) continue;
      const original = state.documents.at(-1)!;
      // The legacy IČO-to-DIČ fallback must never supply an answer to a disputed VAT field.
      for (const key of ["sellerVatId", "buyerVatId", "issuerVatId", "recipientVatId"] as const) {
        if (paths.includes("/" + key)) delete original.data[key];
      }
      // Attached records supply their own identifiers. A late retry preserves existing manual lines.
      open.set(entry.id, paths.filter((path) => {
        if (action.record && (path === "/kind" || (path === "/number" && original.data.number))) return false;
        return !path.startsWith("/lines/") || !!original.data.lines;
      }));
    } else if (action.type === "correct") {
      const paths = open.get(action.document);
      if (paths?.length) open.set(action.document, unresolvedAfterCorrection(paths, action));
    } else if (action.type === "revise") {
      open.delete(action.document);
    }
  }
  // Only new commands are gated. Older events may predate recognition of their source file.
  for (const doc of state.documents) {
    const paths = open.get(doc.id);
    if (paths?.length) doc.unresolved = paths;
  }
  return withoutRemovedEvidence(pendingFiles.length ? { ...state, pendingFiles } : state);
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
