import type { TaskSnapshot, TaskEntry, RecognitionView } from "./api.js";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";
import { randomUUID } from "node:crypto";
import type { Effect, WorkCommand } from "@open-accounting/ontology";
import type { Account, EM } from "./db.js";
import type { Actor, Phase, WorkHeader, WorkRevision, WorkSnapshot, ImportView } from "./api.js";

const key = () => p.string().length(64);
const fields = () => ({
  subject: key(),
  work: key(),
  revision: p.integer(),
  phase: p.string().length(20),
  time: p.bigint("number"),
  actor: p.json<Actor>(),
  snapshot: p.json<WorkSnapshot>(),
});
export const WorkRow = defineEntity({
  name: "WorkItem",
  properties: {
    ...fields(),
    subject: key().primary(),
    work: key().primary(),
    job: key().nullable(),
    external: key().nullable(),
  },
  uniques: [{ properties: ["subject", "external"] }],
});
export type Work = InferEntity<typeof WorkRow>;
export const WorkLog = defineEntity({
  name: "WorkRevision",
  properties: { seq: p.integer().autoincrement().primary(), ...fields() },
  uniques: [{ properties: ["subject", "work", "revision"] }],
});
export const AgentRow = defineEntity({
  name: "WorkAgent",
  properties: {
    id: key().primary(),
    subject: key(),
    account: key(),
    name: p.string().length(80),
    digest: key().unique(),
    automatic: p.boolean(),
    active: p.boolean(),
  },
});
export const JobRow = defineEntity({
  name: "WorkImport",
  properties: {
    id: key().primary(),
    subject: key(),
    account: key(),
    progress: p.json<ImportView>(),
    phase: p.string().length(20),
    modified: p.bigint("number"),
    lease: key().nullable(),
    file: key().nullable(),
  },
});
export const ChunkRow = defineEntity({
  name: "ImportChunk",
  properties: { job: key().primary(), offsetBytes: p.integer().primary(), contents: p.blob().columnType("mediumblob") },
});
export const TaskRow = defineEntity({
  name: "WorkTask",
  properties: {
    subject: key().primary(),
    id: key().primary(),
    taskNumber: p.integer(),
    updated: p.bigint("number"),
    closed: p.boolean(),
    data: p.json<TaskSnapshot>(),
  },
  uniques: [{ name: "work_task_subject_number", properties: ["subject", "taskNumber"] }],
});
export const TaskLog = defineEntity({
  name: "TaskActivity",
  properties: {
    seq: p.integer().primary().autoincrement(),
    subject: key(),
    task: key(),
    request: key(),
    entry: p.json<TaskEntry>(),
    fingerprint: key(),
  },
  uniques: [{ properties: ["subject", "request"] }],
});
export const RecognitionRow = defineEntity({
  name: "DocumentRecognition",
  properties: {
    file: key().primary(),
    subject: key().index(),
    status: p.string().length(20).$type<RecognitionView["status"]>(),
    modified: p.bigint("number"),
    lease: key().nullable(),
    result: p.json<RecognitionView & { attempts?: number }>().nullable(),
  },
  indexes: [{ properties: ["status", "modified"] }],
});
export const workTables = [TaskRow, TaskLog, WorkRow, WorkLog, AgentRow, JobRow, ChunkRow, RecognitionRow];
export async function upgradeWork(em: EM) {
  const common =
    "subject varchar(64) NOT NULL, work varchar(64) NOT NULL, revision int NOT NULL, phase varchar(20) NOT NULL, time bigint NOT NULL, actor json NOT NULL, snapshot json NOT NULL, FOREIGN KEY(subject) REFERENCES subject(id)";
  const tables = [
    "document_recognition (file varchar(64) PRIMARY KEY,subject varchar(64) NOT NULL,status varchar(20) NOT NULL,modified bigint NOT NULL,lease varchar(64),result json,INDEX(subject),INDEX(status,modified),FOREIGN KEY(subject) REFERENCES subject(id))",
    "work_task (subject varchar(64) NOT NULL,id varchar(64) NOT NULL,updated bigint NOT NULL,closed boolean NOT NULL,data json NOT NULL,PRIMARY KEY(subject,id),FOREIGN KEY(subject) REFERENCES subject(id),INDEX(subject,closed,updated))",
    "task_activity (seq int PRIMARY KEY AUTO_INCREMENT,subject varchar(64) NOT NULL,task varchar(64) NOT NULL,request varchar(64) NOT NULL,entry json NOT NULL,fingerprint varchar(64) NOT NULL,UNIQUE(subject,request),INDEX(subject,task,seq),FOREIGN KEY(subject) REFERENCES subject(id))",
    "work_item (" +
      common +
      ",job varchar(64), external varchar(64), PRIMARY KEY(subject,work), UNIQUE(subject,external),INDEX(subject,phase,time),INDEX(subject,job))",
    "work_revision (seq int PRIMARY KEY AUTO_INCREMENT," + common + ", UNIQUE(subject,work,revision))",
    "work_agent (id varchar(64) PRIMARY KEY,subject varchar(64) NOT NULL,account varchar(64) NOT NULL,name varchar(80) NOT NULL,digest varchar(64) UNIQUE NOT NULL,automatic boolean NOT NULL,active boolean NOT NULL,FOREIGN KEY(subject) REFERENCES subject(id))",
    "work_import (id varchar(64) PRIMARY KEY,subject varchar(64) NOT NULL,account varchar(64) NOT NULL,progress json NOT NULL,phase varchar(20) NOT NULL,modified bigint NOT NULL,lease varchar(64),file varchar(64),INDEX(phase,modified),FOREIGN KEY(subject) REFERENCES subject(id))",
    "import_chunk (job varchar(64) NOT NULL,offset_bytes int NOT NULL,contents mediumblob NOT NULL,PRIMARY KEY(job,offset_bytes),FOREIGN KEY(job) REFERENCES work_import(id))",
  ];
  for (const sql of tables)
    await em.execute("CREATE TABLE IF NOT EXISTS " + sql + " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  await upgradeTaskNumbers(em);
}

async function upgradeTaskNumbers(em: EM) {
  const [column] = await em.execute(
    "SELECT IS_NULLABLE AS nullable FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'work_task' AND COLUMN_NAME = 'task_number'",
  );
  if (column?.nullable === "NO") return;
  await em.execute("ALTER TABLE work_task ADD COLUMN IF NOT EXISTS task_number INT NULL");
  // The opening request is the task ID. Its sequence survives edits, closure and soft deletion.
  await em.execute(`UPDATE work_task t JOIN (
    SELECT w.subject, w.id, COALESCE(last_number, 0) + ROW_NUMBER() OVER (
      PARTITION BY w.subject ORDER BY a.seq IS NULL, a.seq, w.id
    ) AS n
    FROM work_task w
    LEFT JOIN task_activity a ON a.subject = w.subject AND a.request = w.id AND a.task = w.id
    LEFT JOIN (SELECT subject, MAX(task_number) AS last_number FROM work_task GROUP BY subject) existing
      ON existing.subject = w.subject
    WHERE w.task_number IS NULL
  ) missing ON missing.subject = t.subject AND missing.id = t.id
  SET t.task_number = missing.n WHERE t.task_number IS NULL`);
  await em.execute(`ALTER TABLE work_task MODIFY COLUMN task_number INT NOT NULL,
    ADD UNIQUE INDEX IF NOT EXISTS work_task_subject_number (subject, task_number)`);
}
export function human(user: Account): Actor {
  return {
    type: "user",
    id: user.id,
    user: user.id,
    name: [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email,
  };
}
type Revision = Pick<Work, "subject" | "work" | "revision" | "actor" | "phase" | "time" | "snapshot">;
function subjectLabel(effect?: Effect) {
  const value = effect?.after as
    | {
        record?: { number?: string };
        event?: { number?: string };
        file?: { name: string };
        document?: { data?: { number?: string } };
        name?: string;
        number?: string;
        reference?: string;
      }
    | undefined;
  const label =
    value?.record?.number ??
    value?.event?.number ??
    value?.file?.name ??
    value?.document?.data?.number ??
    value?.name ??
    value?.number ??
    value?.reference;
  return typeof label === "string" ? label : "";
}
export function header(row: Revision): WorkHeader {
  return {
    id: row.work,
    revision: row.revision,
    title: row.snapshot.change.title,
    phase: row.phase as Phase,
    time: row.time,
    actor: row.actor,
    count: row.snapshot.change.operations.length || row.snapshot.preview?.effects.length || 0,
    subjectLabel:
      row.snapshot.immediate || row.snapshot.task ? subjectLabel(row.snapshot.preview?.effects[0]) : undefined,
    job: row.snapshot.job,
  };
}
export function version(row: Revision): WorkRevision {
  return { ...header(row), snapshot: row.snapshot };
}
export function saveRevision(
  tx: EM,
  subject: string,
  id: string,
  actor: Actor,
  phase: Phase,
  snapshot: WorkSnapshot,
  prior?: Work,
  external?: string,
) {
  const fields = { subject, work: id, actor, time: Date.now(), phase, snapshot, revision: (prior?.revision ?? 0) + 1 };
  tx.create(WorkLog, fields);
  if (prior) {
    Object.assign(prior, fields);
    return prior;
  }
  return tx.create(WorkRow, { ...fields, job: snapshot.job ?? null, external: external ?? null });
}
export function direct(
  tx: EM,
  account: Account,
  subject: string,
  kind: string,
  target: string,
  before: unknown,
  after: unknown,
  effect?: Effect,
  command?: WorkCommand,
) {
  const actor = human(account);
  const id = randomUUID();
  const operation = effect?.operation ?? (command?.type === "contact" && !command.id ? target : id);
  saveRevision(tx, subject, id, actor, "committed", {
    author: actor,
    immediate: true,
    change: { title: kind, sources: [], operations: command ? [{ id: operation, command }] : [] },
    preview: { sources: [], effects: [effect ?? { operation, kind, target, before, after }] },
  });
}
