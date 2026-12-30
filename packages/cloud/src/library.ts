import { removedEvidence, subjectAccess, type Account, type EM } from "./db.js";
import { RecognitionRow } from "./workTables.js";
import type { Library } from "./api.js";

// Keep references and machine observations outside the replayable accounting history.
// In particular, completing inference must never stale an open work proposal.
export function library(em: EM, account: Account, subject: string): Promise<Library> {
  return em.transactional(async (tx) => {
    await subjectAccess(tx, account, subject);
    const removed = await removedEvidence(tx, subject);
    const tasks: Library["tasks"] = {};
    const changes: NonNullable<Library["changes"]> = {};
    const imports: Library["imports"] = {};
    const recognition: Library["recognition"] = {};

    // Include completed tasks. A cancelled or deleted task releases its sources.
    const assignments = await tx.execute<{ source: string; id: string; task_number: number }[]>(
      `SELECT t.id, t.task_number, s.source
       FROM work_task t CROSS JOIN JSON_TABLE(t.data, '$.sources[*]' COLUMNS(source VARCHAR(64) PATH '$')) s
       WHERE t.subject = ? AND JSON_VALUE(t.data, '$.deletedAt') IS NULL
         AND COALESCE(JSON_VALUE(t.data, '$.outcome'), '') <> 'cancelled'
       ORDER BY t.task_number`,
      [subject],
    );
    for (const { source, id, task_number } of assignments) {
      if (!removed.documents.has(source)) (tasks[source] ??= []).push({ id, number: task_number });
    }

    const committed = await tx.execute<{ source: string; id: string; title: string }[]>(
      `SELECT w.work AS id, JSON_VALUE(w.snapshot, '$.change.title') AS title, s.source
       FROM work_item w CROSS JOIN JSON_TABLE(w.snapshot, '$.change.sources[*]' COLUMNS(source VARCHAR(64) PATH '$')) s
       WHERE w.subject = ? AND w.phase = 'committed' ORDER BY w.time`,
      [subject],
    );
    for (const { source, id, title } of committed) {
      if (!removed.documents.has(source)) (changes[source] ??= []).push({ id, title });
    }
    const jobs = await tx.execute<{ file: string; name: string }[]>(
      `SELECT file, JSON_VALUE(progress, '$.name') AS name FROM work_import
       WHERE subject = ? AND file IS NOT NULL AND phase IN ('queued', 'running', 'done')`,
      [subject],
    );
    for (const { file, name } of jobs) {
      if (!removed.files.has(file)) (imports[file] ??= []).push(name);
    }

    for (const { file, status, result } of await tx.find(RecognitionRow, { subject })) {
      if (removed.files.has(file)) continue;
      // Older jobs may contain a preliminary classification. Only publish the final result.
      if (status !== "recognized" || result?.status !== "recognized") {
        recognition[file] = { status: status === "recognized" ? "failed" : status };
        continue;
      }
      recognition[file] = result.comparison
        ? { status, method: "ai", comparison: result.comparison, at: result.at }
        : { status, method: result.method, data: result.data, at: result.at };
    }
    return { tasks, changes, imports, recognition };
  });
}
