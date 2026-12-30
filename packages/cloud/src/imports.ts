import { createHash, randomUUID } from "node:crypto";
import type { InferEntity } from "@mikro-orm/core";
import { SaxesParser } from "saxes";
import { z } from "zod";
import { ChangeSet, parseContract, requiredText, type Observation } from "@open-accounting/ontology";
import {
  check,
  lock,
  FileRow,
  Membership,
  EvidenceRow,
  removedEvidence,
  type Account,
  type Database,
  type EM,
} from "./db.js";
import { permission } from "./work.js";
import { ChunkRow, JobRow, WorkRow, saveRevision, direct } from "./workTables.js";
import type { ImportView, Actor } from "./api.js";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const Id = z.uuid();
const filename = requiredText(128).regex(/^[^\\/\x00-\x1f]+\.(?:ndjson|jsonl|xml)$/i, "invalid-request");
const command = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("start"),
    id: Id,
    name: filename,
    size: z
      .int()
      .min(1)
      .max(512 * 1024 * 1024),
  }),
  z.strictObject({ type: z.literal("source"), id: Id, document: Id }),
  z.strictObject({
    type: z.literal("chunk"),
    id: Id,
    offset: z.int().nonnegative(),
    base64: z.string().min(4).max(400000),
  }),
  z.strictObject({ type: z.literal("cancel"), id: Id }),
]);
export async function jobs(em: EM, account: Account, subject: string) {
  await permission(em, account, subject);
  const rows = await em.find(JobRow, { subject }, { orderBy: { modified: "desc" }, limit: 50 });
  const removed = rows.some((row) => row.file) ? await removedEvidence(em, subject) : undefined;
  return rows.map<ImportView>(({ file, progress }) =>
    file && removed?.files.has(file) ? { ...progress, sourceRemoved: true } : progress,
  );
}
export function queue(em: EM, account: Account, subject: string, input: unknown) {
  const data = parseContract(command, input);
  return em.transactional(async (tx) => {
    const role = await permission(tx, account, subject, true);
    const row = await tx.findOne(JobRow, { id: data.id, subject }, lock);
    if (data.type === "start" || data.type === "source") {
      let name: string,
        size: number,
        file: string | null = null;
      if (data.type === "source") {
        const entry = await tx.findOne(EvidenceRow, { subject, request: data.document });
        check(entry?.action.type === "upload", 422, "document-link");
        check(!(await removedEvidence(tx, subject)).files.has(entry.action.file.id), 422, "document-link");
        name = parseContract(filename, entry.action.file.name);
        size = entry.action.file.size;
        file = entry.action.file.id;
      } else {
        name = data.name;
        size = data.size;
      }
      if (row) {
        check(
          row.account === account.id && row.file === file && row.progress.size === size && row.progress.name === name,
          409,
          "request-id-reused",
        );
        return row.progress;
      }
      const phase = file ? "queued" : "uploading";
      const progress: ImportView = {
        id: data.id,
        name,
        phase,
        size,
        loaded: file ? size : 0,
        processed: 0,
        created: 0,
        duplicates: 0,
        errors: 0,
        problems: [],
        time: Date.now(),
      };
      tx.create(JobRow, {
        id: data.id,
        account: account.id,
        subject,
        phase,
        file,
        progress,
        modified: Date.now(),
        lease: null,
      });
      direct(tx, account, subject, "import", data.id, null, { name, size });
      return progress;
    }
    check(row, 404, "not-found");
    check(row.account === account.id || role === "owner", 403, "write-access-denied");
    const p = row.progress;
    if (data.type === "cancel") {
      check(["uploading", "queued", "running"].includes(row.phase), 409, "conflict");
      row.phase = "cancelled";
      row.progress = { ...p, phase: row.phase };
      row.lease = null;
      direct(tx, account, subject, "cancel", row.id, p.phase, row.phase);
    } else {
      check(row.account === account.id, 403, "write-access-denied");
      const bytes = Buffer.from(data.base64, "base64");
      check(
        bytes.length &&
          bytes.length <= 262144 &&
          bytes.toString("base64") === data.base64 &&
          data.offset + bytes.length <= p.size,
        422,
        "invalid-upload",
      );
      if (data.offset < p.loaded) {
        const part = await tx.findOne(ChunkRow, { job: row.id, offsetBytes: data.offset });
        check(part && Buffer.from(part.contents).equals(bytes), 409, "request-id-reused");
        return p;
      }
      check(row.phase === "uploading" && p.loaded === data.offset, 409, "conflict");
      tx.create(ChunkRow, { job: row.id, offsetBytes: data.offset, contents: bytes });
      const loaded = p.loaded + bytes.length;
      if (loaded === p.size) row.phase = "queued";
      row.progress = { ...p, loaded, phase: row.phase };
    }
    row.modified = Date.now();
    return row.progress;
  });
}
type Candidate = { key: string; change: ChangeSet; fingerprint: string } | { error: string };
const jsonLine = z.strictObject({ key: requiredText(180), change: ChangeSet });
function decodeLine(line: string): Candidate {
  try {
    if (line.length > 65536) return { error: "row-size" };
    const { key, change } = jsonLine.parse(JSON.parse(line));
    if (!change.operations.length) return { error: "empty-work" };
    for (const { command } of change.operations) {
      if (command.type !== "contact") continue;
      if (!command.id && !command.data.ico) return { error: "invalid-ico" };
      if (command.data.registry || command.data.economicSubjectId) return { error: "invalid-row" };
    }
    return { key: "json:" + key, change, fingerprint: sha(JSON.stringify(change)) };
  } catch {
    return { error: "invalid-row" };
  }
}
// Import historical XML as evidence. A received export must never issue an invoice.
function xmlRecords(emit: (value: Candidate) => void, source?: { document: string; file: string }) {
  const xml = new SaxesParser({ xmlns: true });
  const path: string[] = [];
  let header = "",
    values: Record<string, string> = {},
    value = "";
  xml.on("doctype", () => {
    throw new Error("doctype");
  });
  xml.on("opentag", (tag) => {
    if (path.length > 64) throw new Error("xml-depth");
    path.push(tag.local);
    value = "";
    for (const type of ["invoice", "order"])
      if (tag.local === type + "Header" && tag.uri === "http://www.stormware.cz/schema/version_2/" + type + ".xsd") {
        header = tag.local;
        values = {};
      }
  });
  const read = (text: string) => {
    if (value.length < 4096) value += text.slice(0, 4096 - value.length);
  };
  xml.on("text", read);
  xml.on("cdata", read);
  xml.on("closetag", (tag) => {
    if (header) {
      const field = path.slice(path.lastIndexOf(header) + 1).join("/");
      if (
        value.trim() &&
        [
          "id",
          "number/numberRequested",
          "originalDocument",
          "date",
          "text",
          "invoiceType",
          "orderType",
          "partnerIdentity/address/ico",
          "myIdentity/address/ico",
        ].includes(field)
      )
        values[field] = value.trim();
      if (tag.local === header) {
        const type = values.invoiceType || values.orderType;
        const issued = type?.startsWith("issued"),
          order = header === "orderHeader";
        const own = values["myIdentity/address/ico"],
          partner = values["partnerIdentity/address/ico"];
        const number = (!issued && values.originalDocument) || values["number/numberRequested"];
        if (
          !type ||
          ![
            "issuedOrder",
            "receivedOrder",
            "issuedInvoice",
            "receivedInvoice",
            "issuedAdvanceInvoice",
            "receivedAdvanceInvoice",
          ].includes(type) ||
          !number
        )
          emit({ error: "unsupported-xml-row" });
        else {
          const data: Observation = {
            kind: order ? "order" : type.includes("Advance") ? "advance" : "invoice",
            number,
            date: values.date,
            issuer: issued ? own : partner,
            recipient: issued ? partner : own,
            seller: issued !== order ? own : partner,
            buyer: issued !== order ? partner : own,
            note: values.text,
          };
          const result = ChangeSet.safeParse({
            title: "POHODA · " + number,
            sources: source ? [source.document] : [],
            operations: [
              {
                id: randomUUID(),
                command: { type: "evidence", data: { type: "capture", data, files: source ? [source.file] : [] } },
              },
            ],
          });
          if (!result.success) emit({ error: "invalid-row" });
          else
            emit({
              key: ["pohoda", type, own, values.id || [partner, number].join("/")].join(":"),
              fingerprint: sha(JSON.stringify(values)),
              change: result.data,
            });
        }
        header = "";
      }
    }
    path.pop();
    value = "";
  });
  return xml;
}
type Job = { id: string; subject: string; progress: ImportView; account: string; file: string | null; lease: string };
async function* parts(db: Database, job: Job) {
  if (job.file) {
    const file = await db.em.fork().findOneOrFail(FileRow, { subject: job.subject, id: job.file, source: "intake" });
    for (let i = 0; i < file.size; i += 262144) yield file.contents.subarray(i, i + 262144);
    return;
  }
  for (let offset = 0; offset < job.progress.size; ) {
    const row = await db.em.fork().findOneOrFail(ChunkRow, { job: job.id, offsetBytes: offset });
    yield row.contents;
    offset += row.contents.length;
  }
}
export async function original(em: EM, account: Account, subject: string, id: string, db: Database) {
  await permission(em, account, subject);
  const job = await em.findOne(JobRow, { id, subject });
  check(job && job.progress.loaded === job.progress.size, 404, "not-found");
  if (job.file) check(!(await removedEvidence(em, subject)).files.has(job.file), 404, "not-found");
  const iterator = parts(db, { ...job, file: job.file ?? null, lease: "" });
  return new Response(
    new ReadableStream<Uint8Array>({
      async pull(controller) {
        const next = await iterator.next();
        if (next.done) controller.close();
        else controller.enqueue(new Uint8Array(next.value));
      },
      async cancel() {
        await iterator.return(undefined);
      },
    }),
    {
      headers: {
        "content-type": "application/octet-stream",
        "content-security-policy": "sandbox; default-src 'none'",
        "content-disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(job.progress.name),
      },
    },
  );
}
// A source can disappear after queueing or between batches. Keep completed import history intact.
async function cancelIfRemoved(tx: EM, job: InferEntity<typeof JobRow>) {
  if (!job.file || !(await removedEvidence(tx, job.subject)).files.has(job.file)) return false;
  job.phase = "cancelled";
  job.progress = { ...job.progress, phase: job.phase };
  job.lease = null;
  job.modified = Date.now();
  return true;
}
async function claim(db: Database): Promise<Job | "cancelled" | undefined> {
  return db.em.fork().transactional(async (tx) => {
    const job = await tx.findOne(
      JobRow,
      { $or: [{ phase: "queued" }, { phase: "running", modified: { $lt: Date.now() - 60000 } }] },
      { ...lock, orderBy: { modified: "asc" } },
    );
    if (!job) return;
    if (await cancelIfRemoved(tx, job)) return "cancelled" as const;
    const lease = randomUUID();
    job.phase = "running";
    job.modified = Date.now();
    job.lease = lease;
    job.progress = { ...job.progress, phase: "running" };
    return {
      id: job.id,
      subject: job.subject,
      account: job.account,
      file: job.file ?? null,
      lease,
      progress: job.progress,
    };
  });
}
async function checkpoint(db: Database, job: Job, rows: Candidate[], end?: "done" | "failed") {
  return db.em.fork().transactional(async (tx) => {
    const grant = await tx.findOne(Membership, { subject: job.subject, user: job.account }, lock);
    const current = await tx.findOne(JobRow, { id: job.id, lease: job.lease, phase: "running" }, lock);
    if (!current || (await cancelIfRemoved(tx, current))) return false;
    const p = { ...current.progress, problems: [...current.progress.problems] };
    if (!grant || grant.role === "reader") {
      rows = [];
      end = "failed";
      p.problems.push("write-access-denied");
    }
    const actor: Actor = { type: "import", id: job.id, user: job.account, name: p.name };
    const keys = new Map<string, string | undefined>();
    const error = (message: string) => {
      p.errors++;
      if (p.problems.length < 12) p.problems.push(p.processed + " · " + message);
    };
    for (const row of rows) {
      p.processed++;
      if ("error" in row) {
        error(row.error);
        continue;
      }
      const external = sha(row.key);
      if (!keys.has(external)) {
        const found = await tx.findOne(WorkRow, { subject: job.subject, external });
        if (found) keys.set(external, found.snapshot.fingerprint);
      }
      if (keys.has(external)) {
        if (keys.get(external) === row.fingerprint) p.duplicates++;
        else error("changed-source");
        continue;
      }
      saveRevision(
        tx,
        job.subject,
        randomUUID(),
        actor,
        "review",
        {
          author: actor,
          change: row.change,
          job: job.id,
          line: p.processed,
          preview: null,
          fingerprint: row.fingerprint,
        },
        undefined,
        external,
      );
      keys.set(external, row.fingerprint);
      p.created++;
    }
    if (end === "failed") error("import-failed");
    if (end === "done" && !p.processed) error("no-records");
    current.phase = end ?? "running";
    current.modified = Date.now();
    current.progress = { ...p, phase: current.phase };
    return true;
  });
}
// A checkpoint commits proposals and cursor atomically. Reopening XML replays the
// decoder from the start, skipping all already committed records.
export async function runImport(db: Database) {
  const job = await claim(db);
  if (!job) return false;
  if (job === "cancelled") return true;
  try {
    const pending: Candidate[] = [];
    let index = 0;
    const emit = (row: Candidate) => {
      if (++index > job.progress.processed) pending.push(row);
    };
    const isXml = /\.xml$/i.test(job.progress.name);
    const source = job.file
      ? (await db.em.fork().find(EvidenceRow, { subject: job.subject })).find(
          (e) => e.action.type === "upload" && e.action.file.id === job.file,
        )
      : null;
    const parser = isXml
      ? xmlRecords(emit, source && job.file ? { document: source.request, file: job.file } : undefined)
      : null;
    let decoder: TextDecoder | undefined,
      tail = "",
      skip = false;
    let heartbeat = Date.now();
    for await (const part of parts(db, job)) {
      if (!decoder)
        decoder = new TextDecoder(
          isXml &&
          /encoding\s*=\s*["'](?:windows-1250|cp1250)/i.test(Buffer.from(part.subarray(0, 256)).toString("ascii"))
            ? "windows-1250"
            : "utf-8",
          { fatal: true },
        );
      const text = decoder.decode(part, { stream: true });
      if (parser) parser.write(text);
      else {
        const lines = (tail + text).split("\n");
        tail = lines.pop()!;
        for (const line of lines) {
          if (skip) emit({ error: "row-size" });
          else if (line.trim()) emit(decodeLine(line));
          skip = false;
        }
        if (tail.length > 65536) {
          skip = true;
          tail = "";
        }
      }
      while (pending.length >= 25 || Date.now() - heartbeat > 10000) {
        if (!(await checkpoint(db, job, pending.splice(0, 25)))) return true;
        heartbeat = Date.now();
      }
    }
    if (parser) parser.write(decoder!.decode()).close();
    else if (skip) emit({ error: "row-size" });
    else {
      tail += decoder!.decode();
      if (tail.trim()) emit(decodeLine(tail));
    }
    await checkpoint(db, job, pending, "done");
  } catch {
    await checkpoint(db, job, [], "failed");
  }
  return true;
}
