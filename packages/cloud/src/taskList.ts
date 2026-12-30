import { z } from "zod";
import { parseContract } from "@open-accounting/ontology";
import type { Actor, TaskSnapshot, TaskBucket, TaskList } from "./api.js";
import type { Account, EM } from "./db.js";
import { filterTaskSources, normalizeAssignees } from "./tasks.js";
import { permission } from "./work.js";

const actorKey = z.string().regex(/^(user|agent|import):[A-Za-z0-9_-]{1,64}$/);
const filters = z
  .object({
    page: z.coerce.number().int().min(0).max(10000000).default(0),
    status: z.enum(["open", "active", "closed"]).optional(),
    closed: z.enum(["true", "false"]).optional(),
    author: actorKey.optional(),
    assignee: z.union([actorKey, z.literal("unassigned")]).optional(),
  })
  .refine((q) => !q.status || !q.closed, { path: ["closed"], error: "invalid-request" });

const visible = "subject = ? AND JSON_VALUE(data, '$.deletedAt') IS NULL";
// Match normalizeAssignees before pagination. An explicit empty list wins over a legacy value.
const assignees = `COALESCE(JSON_QUERY(data, '$.assignees'), CONCAT('[', JSON_QUERY(data, '$.assignee'), ']'), '[]')`;
const buckets: Record<TaskBucket, string> = {
  open: "closed = 0 AND JSON_VALUE(data, '$.status') = 'open'",
  active: "closed = 0 AND JSON_VALUE(data, '$.status') IN ('working', 'review')",
  closed: "closed = 1",
};

// MariaDB can return JSON columns and computed JSON expressions in different forms.
function decode<T>(value: T | string): T {
  return typeof value === "string" ? JSON.parse(value) : value;
}

// Keep the filter choices stable across pages, buckets and combinations of filters.
// Each identity contributes only its most recent visible snapshot in each role.
async function participants(em: EM, subject: string) {
  const rows = await em.execute<{ kind: "authors" | "assignees"; actor: Actor | string }[]>(
    `WITH people AS (
       SELECT id, updated, JSON_QUERY(data, '$.author') AS author, ${assignees} AS assigned
         FROM work_task WHERE ${visible}
     ), actors AS (
       SELECT id, updated, 'authors' AS kind, author AS actor FROM people
       UNION ALL
       SELECT id, updated, 'assignees' AS kind, JSON_QUERY(assigned, CONCAT('$[', p.idx - 1, ']')) AS actor
         FROM people CROSS JOIN JSON_TABLE(assigned, '$[*]' COLUMNS (idx FOR ORDINALITY)) AS p
     ), ranked AS (
       SELECT kind, actor, ROW_NUMBER() OVER (
         PARTITION BY kind, JSON_VALUE(actor, '$.type'), JSON_VALUE(actor, '$.id')
         ORDER BY updated DESC, id ASC
       ) AS rn
       FROM actors WHERE actor IS NOT NULL
     )
     SELECT kind, actor FROM ranked WHERE rn = 1`,
    [subject],
  );
  const choices: Pick<TaskList, "authors" | "assignees"> = { authors: [], assignees: [] };
  for (const { kind, actor } of rows) choices[kind].push(decode<Actor>(actor));
  const byName = (a: Actor, b: Actor) => a.name.localeCompare(b.name, "cs") || a.id.localeCompare(b.id);
  choices.authors.sort(byName);
  choices.assignees.sort(byName);
  return choices;
}

export async function listTasks(
  em: EM,
  account: Account,
  subject: string,
  query: Record<string, string | undefined>,
): Promise<TaskList> {
  return em.transactional(async (tx) => {
    await permission(tx, account, subject);
    const { page, status, closed, author, assignee } = parseContract(filters, query);
    const conditions = [visible];
    const params = [subject];
    if (author) {
      conditions.push("JSON_CONTAINS(data, JSON_OBJECT('type', ?, 'id', ?), '$.author')");
      params.push(...author.split(":"));
    }
    if (assignee === "unassigned") {
      conditions.push(`JSON_LENGTH(${assignees}) = 0`);
    } else if (assignee) {
      // Test a single actor object so type and id cannot match different people.
      conditions.push(`JSON_CONTAINS(${assignees}, JSON_OBJECT('type', ?, 'id', ?))`);
      params.push(...assignee.split(":"));
    }
    const where = conditions.join(" AND ");
    const [totals] = await tx.execute(
      `SELECT COUNT(CASE WHEN ${buckets.open} THEN 1 END) AS opened,
              COUNT(CASE WHEN ${buckets.active} THEN 1 END) AS active,
              COUNT(CASE WHEN ${buckets.closed} THEN 1 END) AS closed
         FROM work_task WHERE ${where}`,
      params,
    );
    const counts = { open: Number(totals.opened), active: Number(totals.active), closed: Number(totals.closed) };
    // Older clients and agents use closed=false (or no query) for the entire unfinished queue.
    const bucket = status ?? (closed === "true" ? "closed" : undefined);
    const count = bucket ? counts[bucket] : counts.open + counts.active;
    const choices = await participants(tx, subject);
    if (page * 30 >= count) return { rows: [], count, counts, ...choices };

    // Page first so only the visible tasks need their discussion counted.
    const result = await tx.execute<
      { data: TaskSnapshot | string; task_number: number; description: string | null; comments: bigint }[]
    >(
      `SELECT t.data, t.task_number, JSON_VALUE(opening.entry, '$.text') AS description, (
          SELECT COUNT(*) FROM task_activity a
           WHERE a.subject = t.subject AND a.task = t.id AND JSON_VALUE(a.entry, '$.type') = 'comment'
        ) AS comments
       FROM (
         SELECT subject, id, task_number, updated, data FROM work_task
          WHERE ${where} AND ${bucket ? buckets[bucket] : "closed = 0"}
          ORDER BY updated DESC, id ASC LIMIT 30 OFFSET ?
       ) t LEFT JOIN task_activity opening
         ON opening.subject = t.subject AND opening.request = t.id AND opening.task = t.id
       ORDER BY t.updated DESC, t.id ASC`,
      [...params, page * 30],
    );
    const rows = result.map(({ data, task_number, description, comments }) => ({
      ...normalizeAssignees(decode<TaskSnapshot>(data)),
      number: task_number,
      description: description ?? "",
      comments: Number(comments),
    }));
    await filterTaskSources(tx, subject, rows);
    return { rows, count, counts, ...choices };
  });
}
