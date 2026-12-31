import { taskChange } from "./tasks.js";
import { checkNewContact, checkNewRegistries } from "./contactRegistry.js";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import {
  ChangeSet,
  WorkOperation,
  simulate,
  ContractError,
  parseContract,
  requiredText,
  type EvidenceState,
} from "@open-accounting/ontology";
import {
  workspace,
  readEvidence,
  removedEvidence,
  lock,
  check,
  HttpError,
  Membership,
  User,
  ContactRow,
  storedContact,
  RecordRow,
  EvidenceRow,
  type EM,
  type Account,
} from "./db.js";
import {
  AgentRow,
  JobRow,
  TaskRow,
  WorkRow,
  WorkLog,
  header,
  version,
  human,
  saveRevision,
  direct,
  type Work,
} from "./workTables.js";
import type { Actor, TaskSnapshot, WorkDetail, WorkHeader, WorkSnapshot, Workspace, WorkAction } from "./api.js";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const same = (a: unknown, b: unknown) =>
  isDeepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
const Id = z.uuid();
const revision = z.int().positive();
const edit = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("start"), id: Id, change: ChangeSet, task: Id.optional() }),
  z.strictObject({ type: z.literal("append"), id: Id, revision, operation: WorkOperation }),
  z.strictObject({ type: z.literal("replace"), id: Id, revision, change: ChangeSet }),
  z.strictObject({
    type: z.enum(["submit", "commit", "discard", "refresh"]),
    id: Id,
    revision,
    reason: requiredText(500).optional(),
  }),
]);
export async function permission(em: EM, account: Account, subject: string, writing = false) {
  const grant = await em.findOne(Membership, { subject, user: account.id }, writing ? lock : {});
  check(grant, 403, "company-access-denied");
  if (writing) check(grant.role !== "reader", 403, "write-access-denied");
  return grant.role;
}
export async function listWork(em: EM, account: Account, subject: string, query: Record<string, string | undefined>) {
  await permission(em, account, subject);
  const { phase, job, page } = parseContract(
    z.object({
      phase: z.enum(["open", "committed", "discarded", "all"]).default("open"),
      job: Id.optional(),
      page: z.coerce.number().int().min(0).max(10000000).default(0),
    }),
    query,
  );
  const [rows, count] = await em.findAndCount(
    WorkRow,
    {
      subject,
      ...(job && { job }),
      ...(phase === "all" ? {} : { phase: phase === "open" ? { $in: ["review", "draft", "stale"] } : phase }),
    },
    { limit: 25, offset: page * 25, orderBy: { time: "desc", work: "asc" } },
  );
  return { rows: rows.map(header), count };
}
type Trial = ReturnType<typeof simulate.run>;
type Writes = Pick<Trial, "preview" | "entries" | "records">;
function trial(ws: Workspace, evidence: EvidenceState, change: ChangeSet, actor: Actor) {
  return simulate.run(
    { book: ws.book, contacts: ws.contacts, bankAccounts: ws.documents.bankAccounts,
      series: ws.documents.series, postingPresets: ws.documents.postingPresets,
      postingDefaults: ws.documents.postingDefaults, evidence },
    change,
    actor.user,
    Date.now(),
  );
}
export function persistTrial(tx: EM, user: string, subject: string, result: Writes) {
  for (const op of result.preview.effects) {
    if (op.kind !== "contact") continue;
    const { id, ...details } = op.after as Workspace["contacts"][number];
    if (op.before) tx.getReference(ContactRow, id).details = storedContact(details).details;
    else tx.create(ContactRow, { subject, id, ...storedContact(details) });
  }
  for (const entry of result.entries)
    tx.create(EvidenceRow, { user, subject, request: entry.id, created: entry.at, action: entry.action });
  for (const r of result.records)
    tx.create(RecordRow, {
      user,
      subject,
      created: Date.now(),
      request: "work:" + r.id,
      source: r.result.id,
      payload: JSON.stringify(r.command),
      result: r.result,
    });
}
function isOpen(row: Pick<Work, "phase">) {
  return row.phase !== "committed" && row.phase !== "discarded";
}
async function detail(em: EM, row: Work, ws?: Workspace, result?: Trial): Promise<WorkDetail> {
  const revisions = await em.find(WorkLog, { subject: row.subject, work: row.work }, { orderBy: { revision: "desc" } });
  const response: WorkDetail = { work: version(row), history: revisions.map(header) };
  if (row.snapshot.job) {
    const job = await em.findOne(JobRow, { subject: row.subject, id: row.snapshot.job });
    if (job?.file && (await removedEvidence(em, row.subject)).files.has(job.file)) response.sourceRemoved = true;
  }
  if (ws && isOpen(row)) {
    try {
      const predicted =
        result ?? trial(ws, await readEvidence(em, row.subject, ws.book), row.snapshot.change, row.actor);
      response.preview = predicted.preview;
      response.changed = !same(predicted.preview, row.snapshot.preview);
      if (!response.changed) {
        const { book, contacts, evidence } = predicted.state;
        const files = ws.files.filter((file) => !file.source || file.attachmentOnly || evidence.artifacts.some((f) => f.id === file.id));
        response.projection = {
          workspace: { ...ws, book, contacts, files },
          evidence,
        };
      }
    } catch (e) {
      if (!(e instanceof ContractError)) throw e;
      response.issues = e.issues;
    }
  }
  return response;
}
export function getWork(em: EM, user: Account, subject: string, id: string, rev?: string) {
  return em.transactional(async (tx) => {
    await permission(tx, user, subject);
    const row = await tx.findOne(WorkRow, { subject, work: id });
    check(row, 404, "not-found");
    if (rev) {
      const old = await tx.findOne(WorkLog, {
        subject,
        work: id,
        revision: parseContract(z.coerce.number().int().positive(), rev),
      });
      check(old, 404, "not-found");
      return { ...(await detail(tx, row)), work: version(old) };
    }
    return detail(tx, row, isOpen(row) ? await workspace(tx, user, subject) : undefined);
  });
}
export function changeWork(em: EM, user: Account, subject: string, raw: unknown) {
  const data: WorkAction = parseContract(edit, raw);
  return em.transactional(async (tx) => {
    const ws = await workspace(tx, user, subject, true);
    const actor = human(user);
    const prior = await tx.findOne(WorkRow, { subject, work: data.id }, lock);
    if (data.type === "start") {
      if (prior) {
        check(
          prior.snapshot.author.id === actor.id &&
            prior.snapshot.task === data.task &&
            same(data.change, prior.snapshot.change),
          409,
          "request-id-reused",
        );
        return detail(tx, prior, ws);
      }
      await checkNewRegistries(tx, data.change.operations);
      const result = trial(ws, await readEvidence(tx, subject, ws.book), data.change, actor);
      const row = saveRevision(tx, subject, data.id, actor, "draft", {
        author: actor,
        change: data.change,
        task: data.task,
        preview: result.preview,
      });
      await taskChange(tx, subject, data.task, header(row));
      await tx.flush();
      return detail(tx, row, ws, result);
    }
    check(prior, 404, "not-found");
    const snapshot = prior.snapshot;
    check(data.type !== "commit" || !snapshot.task, 409, "task-completion-required");
    if (
      ((data.type === "commit" && prior.phase === "committed") ||
        (data.type === "discard" && prior.phase === "discarded")) &&
      prior.revision === data.revision + 1
    )
      return detail(tx, prior);
    if (
      data.type === "append" &&
      prior.revision === data.revision + 1 &&
      prior.actor.id === actor.id &&
      same(snapshot.change.operations.at(-1), data.operation)
    )
      return detail(tx, prior, ws);
    check(prior.revision === data.revision && isOpen(prior), 409, "stale-work");
    if (data.type === "discard") {
      saveRevision(tx, subject, data.id, actor, "discarded", { ...snapshot, reason: data.reason }, prior);
      await taskChange(tx, subject, snapshot.task, header(prior));
      await tx.flush();
      return detail(tx, prior);
    }
    const evidence = await readEvidence(tx, subject, ws.book);
    const change =
      data.type === "replace"
        ? data.change
        : data.type === "append"
          ? { ...snapshot.change, operations: [...snapshot.change.operations, data.operation] }
          : snapshot.change;
    if (data.type === "commit" || data.type === "submit") check(change.operations.length, 422, "empty-work");
    if (data.type === "append")
      check(same(snapshot.preview, trial(ws, evidence, snapshot.change, actor).preview), 409, "stale-work");
    if (data.type === "append" || data.type === "replace")
      await checkNewRegistries(tx, change.operations);
    const result = trial(ws, evidence, change, actor);
    const current = same(snapshot.preview, result.preview);
    if (data.type === "commit" || data.type === "submit") check(current, 409, "stale-work");
    const phase = data.type === "commit" ? "committed" : data.type === "submit" ? "review" : "draft";
    if (phase === "committed") await persist(tx, user.id, subject, result);
    saveRevision(
      tx,
      subject,
      data.id,
      actor,
      phase,
      { ...snapshot, change, preview: result.preview, reason: "reason" in data ? data.reason : undefined },
      prior,
    );
    await taskChange(tx, subject, snapshot.task, header(prior));
    await tx.flush();
    return detail(tx, prior, ws, result);
  });
}
async function persist(tx: EM, user: string, subject: string, result: Writes) {
  // Load existing contacts under the same subject lock before updating them.
  for (const effect of result.preview.effects) {
    if (effect.kind !== "contact") continue;
    if (effect.before) await tx.findOne(ContactRow, { id: effect.target, subject });
    else await checkNewContact(tx, effect.after as Workspace["contacts"][number]);
  }
  persistTrial(tx, user, subject, result);
}

// The caller holds the workspace and task locks and records the decisions in task history.
export async function resolveTaskWork(
  tx: EM,
  ws: Workspace,
  subject: string,
  task: TaskSnapshot,
  selected: { id: string; revision: number }[],
  actor: Actor,
): Promise<WorkHeader[]> {
  check(actor.type === "user" && ws.role !== "reader", 403, "write-access-denied");
  const pending = task.changes.filter(isOpen);
  const accepted = new Set(selected.map(({ id }) => id));
  check(accepted.size === selected.length && accepted.size <= pending.length, 409, "stale-work");
  if (!pending.length) return [];
  const rows = await tx.find(WorkRow, { subject, work: { $in: pending.map((item) => item.id) } }, lock);
  const byId = new Map(rows.map((row) => [row.work, row]));
  check(byId.size === pending.length, 409, "stale-work");
  for (const { id, revision } of selected) check(byId.get(id)?.revision === revision, 409, "stale-work");

  // Follow the displayed proposal order, regardless of the order in which boxes were checked.
  const ordered = pending.map(({ id, revision, phase }) => {
    const row = byId.get(id);
    check(row && row.snapshot.task === task.id && row.revision === revision && row.phase === phase, 409, "stale-work");
    return row;
  });
  const writes = new Map<string, Writes>();
  if (accepted.size) {
    let evidence = await readEvidence(tx, subject, ws.book);
    const operations = new Set<string>();
    for (const row of ordered) {
      if (!accepted.has(row.work)) continue;
      const { change, preview } = row.snapshot;
      check(change.operations.length, 422, "empty-work");
      for (const operation of change.operations) {
        const key = operation.id.toLowerCase();
        check(!operations.has(key), 409, "stale-work");
        operations.add(key);
      }
      let result: Trial;
      try {
        result = trial(ws, evidence, change, actor);
      } catch (error) {
        if (error instanceof ContractError) throw new HttpError(409, "stale-work");
        throw error;
      }
      check(same(result.preview, preview), 409, "stale-work");
      writes.set(row.work, { preview: result.preview, entries: result.entries, records: result.records });
      ws = { ...ws, book: result.state.book, contacts: result.state.contacts };
      evidence = result.state.evidence;
    }
  }

  const decisions: WorkHeader[] = [];
  for (const row of ordered) {
    const result = writes.get(row.work);
    if (result) {
      await persist(tx, actor.user, subject, result);
      saveRevision(tx, subject, row.work, actor, "committed", { ...row.snapshot, preview: result.preview }, row);
    } else {
      const snapshot = { ...row.snapshot, reason: "not-selected-on-task-completion" };
      saveRevision(tx, subject, row.work, actor, "discarded", snapshot, row);
    }
    decisions.push(header(row));
  }
  return decisions;
}

const policy = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("create"), name: requiredText(80) }),
  z.strictObject({ type: z.literal("mode"), id: Id, automatic: z.boolean() }),
  z.strictObject({ type: z.literal("revoke"), id: Id }),
]);
function publicAgent(a: { id: string; name: string; active: boolean }) {
  // Older database rows may still carry an automatic grant. It no longer authorizes posting.
  return { id: a.id, name: a.name, automatic: false, active: a.active };
}
export async function agents(em: EM, user: Account, subject: string) {
  check((await permission(em, user, subject)) === "owner", 403, "owner-required");
  return (await em.find(AgentRow, { subject })).map(publicAgent);
}
export function configureAgent(em: EM, user: Account, subject: string, input: unknown) {
  return em.transactional(async (tx) => {
    check((await permission(tx, user, subject, true)) === "owner", 403, "owner-required");
    const data = parseContract(policy, input);
    if (data.type === "create") {
      const token = "oa_" + randomBytes(32).toString("hex");
      const a = tx.create(AgentRow, {
        id: randomUUID(),
        subject,
        account: user.id,
        name: data.name,
        digest: sha(token),
        automatic: false,
        active: true,
      });
      direct(tx, user, subject, "agent", a.id, null, publicAgent(a));
      return { agent: publicAgent(a), token };
    }
    const a = await tx.findOne(AgentRow, { subject, id: data.id, active: true }, lock);
    check(a, 404, "not-found");
    const before = publicAgent(a);
    if (data.type === "mode") {
      check(!data.automatic, 409, "agent-review-required");
      a.automatic = false;
      a.account = user.id;
    } else {
      a.active = false;
      a.automatic = false;
    }
    direct(tx, user, subject, "agent", a.id, before, publicAgent(a));
    return { agent: publicAgent(a) };
  });
}
export async function identifyAgent(em: EM, subject: string, token: string | null) {
  check(token && /^Bearer oa_[a-f0-9]{64}$/.test(token), 401, "agent-denied");
  const agent = await em.findOne(AgentRow, { subject, digest: sha(token.slice(7)), active: true });
  check(agent, 401, "agent-denied");
  const account = await em.findOneOrFail(User, { id: agent.account });
  check((await permission(em, account, subject)) === "owner", 403, "agent-denied");
  return { account, agent };
}
export async function readAgentWork(em: EM, subject: string, token: string | null, id: string) {
  const { agent } = await identifyAgent(em, subject, token);
  const row = await em.findOne(WorkRow, { subject, work: id });
  check(row && row.snapshot.author.type === "agent" && row.snapshot.author.id === agent.id, 404, "not-found");
  return version(row);
}
export function agentWork(em: EM, subject: string, token: string | null, input: unknown) {
  return em.transactional(async (tx) => {
    const { account, agent } = await identifyAgent(tx, subject, token);
    const ws = await workspace(tx, account, subject, true);
    const active = await tx.findOne(
      AgentRow,
      { id: agent.id, subject, account: account.id, active: true },
      { ...lock, refresh: true },
    );
    check(active && ws.role === "owner", 403, "agent-denied");
    const data = parseContract(
      z.strictObject({
        id: Id,
        change: ChangeSet,
        task: Id.optional(),
        taskRevision: revision.optional(),
        review: z.boolean().optional(),
        simulate: z.boolean().optional(),
      }),
      input,
    );
    check(data.change.operations.length, 422, "empty-work");
    const actor: Actor = {
      type: "agent",
      id: active.id,
      name: active.name,
      user: account.id,
      authorizedBy: account.id,
    };
    const fingerprint = sha(JSON.stringify([data.change, data.task]));
    const prior = await tx.findOne(WorkRow, { subject, work: data.id });
    if (prior) {
      check(
        prior.snapshot.author.id === actor.id && prior.snapshot.fingerprint === fingerprint,
        409,
        "request-id-reused",
      );
      return version(prior);
    }
    if (data.task) {
      const task = await tx.findOne(TaskRow, { subject, id: data.task }, lock);
      check(task && !task.closed && task.data.deletedAt === undefined, 409, "task-closed");
      if (data.taskRevision !== undefined) check(data.taskRevision === task.data.revision, 409, "stale-task");
    }
    await checkNewRegistries(tx, data.change.operations);
    const result = trial(ws, await readEvidence(tx, subject, ws.book), data.change, actor);
    const snapshot: WorkSnapshot = {
      author: actor,
      change: data.change,
      preview: result.preview,
      automatic: false,
      fingerprint,
      task: data.task,
    };
    if (data.simulate) return { simulation: result.preview };
    const row = saveRevision(tx, subject, data.id, actor, "review", snapshot);
    await taskChange(tx, subject, data.task, header(row));
    return version(row);
  });
}
