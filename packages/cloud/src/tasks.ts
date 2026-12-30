import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { parseContract } from "@open-accounting/ontology";
import { check, lock, Membership, User, subjectAccess, workspace, readEvidence, removedEvidence, type EM, type Account } from "./db.js";
import type { Actor, Role, TaskSnapshot, TaskDetail, TaskEntry, TaskProgress, WorkHeader } from "./api.js";
import { AgentRow, TaskRow, TaskLog, human } from "./workTables.js";
import { resolveTaskWork } from "./work.js";
const id = z.uuid();
const note = z.string().trim().min(1).max(5000);
const sources = z.array(id).max(64);
const revision = z.int().positive();
const progress = z.enum(["open", "working"]);
const memberId = z.string().min(1).max(64);
const users = z.array(memberId).refine((ids) => new Set(ids).size === ids.length);
const schema = z.discriminatedUnion("type", [
  z
    .strictObject({
      type: z.literal("open"),
      requestId: id,
      text: z.string().trim().max(5000).default(""),
      sources: sources.default([]),
      status: progress.optional(),
      user: memberId.optional(),
      users: users.optional(),
    })
    .refine((a) => !a.user || !a.users),
  z.strictObject({ type: z.literal("comment"), requestId: id, id, text: note, sources: sources.default([]) }),
  z.strictObject({ type: z.literal("attach"), requestId: id, id, sources: sources.min(1) }),
  z.strictObject({ type: z.literal("status"), requestId: id, id, revision, status: progress }),
  z.strictObject({
    type: z.enum(["claim", "release", "review", "return", "reopen", "delete"]),
    requestId: id,
    id,
    revision,
  }),
  z.strictObject({
    type: z.literal("close"),
    requestId: id,
    id,
    revision,
    outcome: z.enum(["done", "cancelled"]).optional(),
    decisions: z.array(z.strictObject({ id, revision, accept: z.boolean() })).optional(),
  }),
  z
    .strictObject({
      type: z.literal("assign"),
      requestId: id,
      id,
      revision,
      agent: id.optional(),
      user: memberId.nullable().optional(),
      users: users.optional(),
    })
    .refine((a) => [a.user, a.users, a.agent].filter((v) => v !== undefined).length === 1),
]);
export async function taskMembers(em: EM, account: Account, subject: string) {
  const grant = await em.findOne(Membership, { subject, user: account.id });
  check(grant, 403, "company-access-denied");
  check(grant.role !== "reader", 403, "write-access-denied");
  const rows = await em.find(Membership, { subject });
  return (await em.find(User, { id: { $in: rows.map((r) => r.user) } })).map((user) => ({
    id: user.id,
    name: human(user).name,
  }));
}
export function normalizeAssignees({ assignee, ...task }: TaskSnapshot) {
  return { ...task, assignees: task.assignees ?? (assignee ? [assignee] : []) };
}
// Filter current task views only. Timeline entries preserve the original source IDs.
export async function filterTaskSources(em: EM, subject: string, tasks: TaskSnapshot[]) {
  if (!tasks.some((task) => task.sources.length)) return;
  const removed = await removedEvidence(em, subject);
  for (const task of tasks) task.sources = task.sources.filter((id) => !removed.documents.has(id));
}
async function humanAssignees(tx: EM, subject: string, ids: string[]) {
  if (!ids.length) return [];
  const members = await tx.find(Membership, { subject, user: { $in: ids } });
  check(members.length === ids.length, 403, "company-access-denied");
  const accounts = await tx.find(User, { id: { $in: members.map((m) => m.user) } });
  const byId = new Map(accounts.map((account) => [account.id, human(account)]));
  return ids.map((id) => {
    const actor = byId.get(id);
    check(actor, 403, "company-access-denied");
    return actor;
  });
}
const actorKey = (actor: Actor) => actor.type + ":" + actor.id;
function assign(task: ReturnType<typeof normalizeAssignees>, entry: TaskEntry, next: Actor[]) {
  const previous = new Set(task.assignees.map(actorKey));
  const current = new Set(next.map(actorKey));
  entry.added = next.filter((a) => !previous.has(actorKey(a)));
  entry.removed = task.assignees.filter((a) => !current.has(actorKey(a)));
  task.assignees = next;
}
// Older tasks in review or closed predate independent assignment and progress.
function progressOf(task: TaskSnapshot): TaskProgress {
  if (task.status === "open" || task.status === "working") return task.status;
  return task.resumeStatus ?? (task.assignees?.length || task.assignee ? "working" : "open");
}
type Viewer = { role: Role; user: string; agentId?: string };
function mayDelete(task: TaskSnapshot, { role, user, agentId }: Viewer) {
  const author = task.author.type === "user" && task.author.id === user;
  return !agentId && (role === "owner" || (role === "accountant" && author));
}
export async function readTask(
  em: EM,
  account: Account,
  subject: string,
  id: string,
  agentId?: string,
): Promise<TaskDetail> {
  const membership = await em.findOne(Membership, { subject, user: account.id });
  check(membership, 403, "company-access-denied");
  return taskDetail(em, subject, id, { role: membership.role, user: account.id, agentId });
}
async function taskDetail(
  em: EM,
  subject: string,
  id: string,
  viewer: Viewer,
  deletionReceipt = false,
): Promise<TaskDetail> {
  const row = await em.findOne(TaskRow, { subject, id });
  check(row, 404, "not-found");
  const { role, user, agentId } = viewer;
  const allowed = mayDelete(row.data, viewer);
  const deleted = row.data.deletedAt !== undefined;
  check(!deleted || (deletionReceipt && allowed), 404, "not-found");
  const events = await em.find(TaskLog, { subject, task: id }, { orderBy: { seq: "asc" } });
  const task = { ...normalizeAssignees(row.data), number: row.taskNumber };
  await filterTaskSources(em, subject, [task]);
  return {
    task,
    entries: events.map((e) => e.entry),
    canDelete: !deleted && allowed,
    canRelease:
      !deleted &&
      role !== "reader" &&
      task.assignees.some((a) => a.type === (agentId ? "agent" : "user") && a.id === (agentId ?? user)),
  };
}
function activity<T extends TaskSnapshot>(tx: EM, subject: string, task: T, entry: TaskEntry, fingerprint: string) {
  tx.create(TaskLog, { subject, task: task.id, request: entry.id, entry, fingerprint });
  return { ...task, revision: task.revision + 1, updated: entry.time };
}
export async function taskChange(tx: EM, subject: string, task: string | undefined, work: WorkHeader) {
  if (!task) return;
  const row = await tx.findOne(TaskRow, { subject, id: task }, lock);
  check(row && !row.closed && row.data.deletedAt === undefined, 409, "task-closed");
  const event: TaskEntry = { id: randomUUID(), actor: work.actor, type: "change", time: Date.now(), work };
  const changes = [work, ...row.data.changes.filter((c) => c.id !== work.id)];
  const next = { ...normalizeAssignees(row.data), changes };
  if (changes.some((c) => c.phase === "review")) {
    next.resumeStatus = progressOf(row.data);
    next.status = "review";
  } else if (row.data.status !== "review") {
    next.status = "working";
  } else if (row.data.changes.some((c) => c.phase === "review")) {
    next.status = row.data.resumeStatus ?? "working";
    delete next.resumeStatus;
  }
  row.data = activity(tx, subject, next, event, event.id);
  row.updated = row.data.updated;
}
export function editTask(em: EM, account: Account, subject: string, input: unknown, agentId?: string) {
  const a = parseContract(schema, input);
  return em.transactional(async (tx) => {
    let actor: Actor = human(account);
    // Ordinary discussion and status changes need no book or evidence replay.
    const ws =
      ("sources" in a && a.sources.length) || (a.type === "close" && a.decisions?.length)
        ? await workspace(tx, account, subject, true)
        : await subjectAccess(tx, account, subject, true);
    if (agentId) {
      const agent = await tx.findOne(
        AgentRow,
        { subject, id: agentId, active: true, account: account.id },
        { ...lock, refresh: true },
      );
      check(agent && ws.role === "owner", 403, "agent-denied");
      actor = { type: "agent", id: agent.id, user: account.id, authorizedBy: account.id, name: agent.name };
      check(!["assign", "status", "return", "reopen", "close", "delete"].includes(a.type), 403, "agent-denied");
      if (a.type === "open")
        check(a.status === undefined && a.user === undefined && a.users === undefined, 403, "agent-denied");
    }
    const target = a.type === "open" ? a.requestId : a.id;
    const viewer = { role: ws.role, user: account.id, agentId };
    // Only the successful delete or an identical retry may return a deleted task.
    const result = () => taskDetail(tx, subject, target, viewer, a.type === "delete");
    const fingerprint = createHash("sha256")
      .update(JSON.stringify([actor.type, actor.id, a]))
      .digest("hex");
    const old = await tx.findOne(TaskLog, { subject, request: a.requestId });
    if (old) {
      check(old.fingerprint === fingerprint, 409, "request-id-reused");
      return result();
    }
    const entry: TaskEntry = { id: a.requestId, actor, time: Date.now(), type: a.type };
    let sourceLabel = "";
    if ("sources" in a && "book" in ws) {
      const evidence = await readEvidence(tx, subject, ws.book);
      const docs = a.sources.map((id) => evidence.documents.find((d) => d.id === id && d.status !== "archived"));
      check(docs.every(Boolean), 422, "document-link");
      entry.sources = [...new Set(a.sources)];
      sourceLabel = docs[0]?.data.number || evidence.artifacts.find((f) => docs[0]?.files.includes(f.id))?.name || "";
    }
    if ("text" in a) entry.text = a.text;
    if (a.type === "open") {
      check(a.text || a.sources.length, 422, "empty-task");
      const title = (a.text.split("\n")[0] || sourceLabel || "Zpracovat podklady").slice(0, 160);
      entry.status = a.status ?? "open";
      const assignees = await humanAssignees(tx, subject, a.users ?? (a.user ? [a.user] : []));
      if (assignees.length) entry.added = assignees;
      const data = activity(
        tx,
        subject,
        {
          id: target,
          title,
          author: actor,
          status: entry.status,
          assignees,
          revision: 0,
          updated: entry.time,
          sources: entry.sources ?? [],
          changes: [],
        },
        entry,
        fingerprint,
      );
      // subjectAccess holds the company write lock. Deleted rows still reserve their numbers.
      const [last] = await tx.execute("SELECT MAX(task_number) AS n FROM work_task WHERE subject = ?", [subject]);
      tx.create(TaskRow, {
        subject,
        id: target,
        taskNumber: Number(last.n) + 1,
        closed: false,
        data,
        updated: entry.time,
      });
    } else {
      const row = await tx.findOne(TaskRow, { subject, id: target }, lock);
      check(row && row.data.deletedAt === undefined, 404, "not-found");
      let task = normalizeAssignees(row.data);
      if (a.type === "delete") check(mayDelete(task, viewer), 403, "write-access-denied");
      if ("revision" in a) check(task.revision === a.revision, 409, "stale-task");
      if (a.type !== "delete") check(a.type === "reopen" ? row.closed : !row.closed, 409, "task-closed");
      if (task.status === "review") task.resumeStatus ??= progressOf(task);
      switch (a.type) {
        case "comment":
        case "attach":
          task.sources = [...new Set([...task.sources, ...a.sources])];
          if (task.sources.length > 64) await filterTaskSources(tx, subject, [task]);
          check(task.sources.length <= 64, 422, "document-over-limit");
          break;
        case "status":
          check(task.status !== "review", 409, "task-in-review");
          entry.status = task.status = a.status;
          break;
        case "assign": {
          if (a.agent) {
            check(ws.role === "owner", 403, "owner-required");
            const agent = await tx.findOne(AgentRow, { subject, id: a.agent, active: true });
            check(agent, 403, "agent-denied");
            assign(task, entry, [
              ...task.assignees.filter((m) => m.type !== "agent" || m.id !== agent.id),
              { id: agent.id, type: "agent", user: agent.account, name: agent.name },
            ]);
          } else {
            const people = await humanAssignees(tx, subject, a.users ?? (a.user ? [a.user] : []));
            assign(task, entry, [...task.assignees.filter((m) => m.type !== "user"), ...people]);
          }
          break;
        }
        case "claim":
          check(!task.assignees.some((m) => actorKey(m) === actorKey(actor)), 409, "task-taken");
          assign(task, entry, [...task.assignees, actor]);
          if (task.status !== "review") entry.status = task.status = "working";
          break;
        case "release": {
          const others = task.assignees.filter((m) => actorKey(m) !== actorKey(actor));
          check(others.length < task.assignees.length, 403, "write-access-denied");
          assign(task, entry, others);
          if (!others.length && task.status !== "review") entry.status = task.status = "open";
          break;
        }
        case "review":
          task.resumeStatus = progressOf(task);
          task.status = "review";
          break;
        case "reopen":
        case "return":
          delete task.outcome;
          entry.status = task.status = progressOf(task);
          delete task.resumeStatus;
          break;
        case "close": {
          const pending = task.changes.filter((c) => c.phase !== "committed" && c.phase !== "discarded");
          const decisions = a.decisions ?? [];
          const versions = new Map(decisions.map((d) => [d.id, d.revision]));
          check(
            decisions.length === pending.length && pending.every((w) => versions.get(w.id) === w.revision),
            409,
            "unfinished-work",
          );
          if (pending.length) {
            const selected = decisions.filter((d) => d.accept);
            check(!selected.length || a.outcome !== "cancelled", 422, "invalid-request");
            check("book" in ws, 409, "unfinished-work");
            const decided = await resolveTaskWork(tx, ws, subject, task, selected, actor);
            const resolved = new Map(decided.map((w) => [w.id, w]));
            task.changes = task.changes.map((w) => resolved.get(w.id) ?? w);
            for (const work of decided) {
              const event: TaskEntry = { id: randomUUID(), actor, type: "change", time: work.time, work };
              task = activity(tx, subject, task, event, event.id);
            }
            entry.time = Date.now();
          }
          entry.outcome = task.outcome = a.outcome ?? "done";
          task.resumeStatus = progressOf(task);
          task.status = "closed";
          break;
        }
        case "delete":
          check(
            task.changes.every((c) => c.phase === "committed" || c.phase === "discarded"),
            409,
            "unfinished-work",
          );
          task.deletedAt = entry.time;
          break;
      }
      row.data = activity(tx, subject, task, entry, fingerprint);
      row.closed = task.status === "closed";
      row.updated = entry.time;
    }
    await tx.flush();
    return result();
  });
}
