import { randomUUID } from "node:crypto";
import { RecognitionTransientError, type Recognizer } from "@open-accounting/intelligence";
import { FileRow, attachmentPrefix, check, lock, removedEvidence, subjectAccess, type Account, type Database, type EM } from "./db.js";
import { RecognitionRow } from "./workTables.js";
import type { RecognitionView } from "./api.js";

// Two delayed retries for transient errors. Abandoned leases consume the same budget.
const retryDelays = [5_000, 15_000];

export async function prepareRecognition(em: EM, configured: boolean, subject?: string) {
  const args = subject ? [Date.now(), subject] : [Date.now()];
  // Originals predating recognition were never enrolled for external processing.
  // Only the local XML parser may process these without an explicit request.
  await em.execute(
    `INSERT INTO document_recognition (file, subject, status, modified)
     SELECT f.id, f.subject_id,
       IF(LOWER(f.name) LIKE '%.isdoc' OR LOWER(f.name) LIKE '%.xml', 'queued', 'legacy'), ?
     FROM document_file f LEFT JOIN document_recognition j ON j.file = f.id
     WHERE f.source IS NOT NULL AND f.source NOT LIKE '${attachmentPrefix}%' AND j.file IS NULL ${subject ? "AND f.subject_id = ?" : ""}
     ON DUPLICATE KEY UPDATE file = VALUES(file)`,
    args,
  );
  if (!configured) return;
  // Resume enrolled uploads once credentials are available, excluding removed originals.
  await em.execute(
    `UPDATE document_recognition j JOIN evidence_event e
       ON e.subject_id = j.subject AND JSON_VALUE(e.action, '$.file.id') = j.file
     SET j.status = 'queued', j.modified = ?
     WHERE j.status = 'unconfigured' ${subject ? "AND j.subject = ?" : ""}
       AND COALESCE((
         SELECT JSON_VALUE(r.action, '$.status') FROM evidence_event r
         WHERE r.subject_id = e.subject_id AND JSON_VALUE(r.action, '$.type') = 'review'
           AND JSON_VALUE(r.action, '$.document') = e.request
         ORDER BY r.seq DESC LIMIT 1
       ), '') <> 'archived'`,
    args,
  );
}

// Persist the job atomically with the bytes. Recognition never changes the
// evidence stream, its revision, or the document's user-entered observations.
export function queueRecognition(tx: EM, subject: string, file: string) {
  tx.create(RecognitionRow, { subject, file, status: "queued", modified: Date.now(), lease: null, result: null });
}

export function retryRecognition(em: EM, account: Account, subject: string, file: string) {
  return em.transactional(async (tx) => {
    await subjectAccess(tx, account, subject, true);
    const original = await tx.findOne(FileRow, { id: file, subject, source: { $ne: null } }, { fields: ["id", "source"] });
    check(original && !original.source?.startsWith(attachmentPrefix) &&
      !(await removedEvidence(tx, subject)).files.has(file), 404, "not-found");
    const job = await tx.findOne(RecognitionRow, { subject, file }, lock);
    if (!job) queueRecognition(tx, subject, file);
    else {
      check(["legacy", "failed", "unconfigured"].includes(job.status), 409, "conflict");
      job.status = "queued";
      job.modified = Date.now();
    }
    return { status: "queued" } as const;
  });
}

export async function runRecognition(db: Database, recognize: Recognizer, subject?: string) {
  const lease = randomUUID();
  const job = await db.em.fork().transactional(async (tx) => {
    const now = Date.now();
    const row = await tx.findOne(
      RecognitionRow,
      {
        ...(subject ? { subject } : {}),
        $or: [
          { status: "queued", modified: { $lte: now } },
          { status: "processing", modified: { $lt: now - 120_000 } },
        ],
      },
      { ...lock, orderBy: { modified: "asc", file: "asc" } },
    );
    if (!row) return false;
    const attempts = (row.result?.attempts ?? 0) + 1;
    row.modified = now;
    if (attempts > retryDelays.length + 1 || (await removedEvidence(tx, row.subject)).files.has(row.file)) {
      row.status = "failed";
      row.result = { status: "failed" };
      row.lease = null;
      return true;
    }
    row.status = "processing";
    row.lease = lease;
    row.result = { status: "processing", attempts };
    return { file: row.file, subject: row.subject, attempts };
  });
  if (typeof job === "boolean") return job;

  // Never hold a transaction over inference, and never persist raw model output,
  // prompt text, transport errors or credentials in the user-visible projection.
  const condition = { subject: job.subject, file: job.file, lease, status: "processing" } as const;
  let result: RecognitionView;
  try {
    const file = await db.em.fork().findOneOrFail(FileRow, {
      id: job.file,
      subject: job.subject,
      source: { $ne: null },
    });
    const output = await recognize({ name: file.name, contents: Buffer.from(file.contents) });
    if (output.type === "successful" || output.type === "partial") {
      result = { status: "recognized", method: "ai", comparison: output, at: Date.now() };
    } else if (output.type === "isdoc") {
      result = { status: "recognized", method: "isdoc", data: output.data, at: Date.now() };
    } else {
      result = { status: output.type };
    }
  } catch (error) {
    result = {
      status: error instanceof RecognitionTransientError && job.attempts <= retryDelays.length ? "queued" : "failed",
    };
  }
  const retrying = result.status === "queued";
  // Publish both reads and their comparison together, only if this worker still owns the job.
  await db.em.fork().nativeUpdate(RecognitionRow, condition, {
    status: result.status,
    result: retrying ? { ...result, attempts: job.attempts } : result,
    lease: null,
    // For queued work this indexed timestamp is the earliest eligible claim time.
    modified: Date.now() + (retrying ? retryDelays[job.attempts - 1] : 0),
  });
  return true;
}
