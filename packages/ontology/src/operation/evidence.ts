import { minor } from "../entity/money.js";
import type { Direction } from "../entity/document.js";
import type { Invoice, ReceivedInvoice } from "../entity/invoice.js";
import type { Party } from "../entity/party.js";
import { Dic, Ico } from "../entity/primitive.js";
import { z } from "zod";
import { parseContract, requireFact } from "../diagnostics.js";
import { law } from "../statutes/index.js";
import { recognitionObservation } from "../entity/recognition.js";
import {
  Artifact,
  BusinessEvent,
  EvidenceAction,
  observationLineLimit,
  type Activity,
  type EvidenceState,
  type EvidenceKind,
  Observation,
  type EvidenceEntry,
  type EvidenceDocument,
  type EvidenceTarget,
} from "../entity/evidence.js";
import type { DocumentRow } from "./document.js";
import { invoiceTotal } from "./invoiceTax.js";

export function commercialRole(parties: Pick<Observation, "seller" | "buyer">, ico: string) {
  if (parties.seller === ico && parties.buyer === ico) return "internal";
  if (parties.buyer === ico) return "buyer";
  if (parties.seller === ico) return "seller";
  return parties.seller && parties.buyer ? "external" : "unknown";
}
export function documentPerspective(
  data: Pick<Observation, "kind" | "seller" | "buyer" | "issuer" | "recipient">,
  ico: string,
) {
  const order = data.kind === "order";
  const infer = data.kind !== "unknown" && data.kind !== "other";
  const issuer = data.issuer || (infer ? (order ? data.buyer : data.seller) : undefined);
  const recipient = data.recipient || (infer ? (order ? data.seller : data.buyer) : undefined);
  if (issuer === ico && recipient === ico) return "internal";
  if (issuer === ico) return "issued";
  if (recipient === ico) return "received";
  return issuer && recipient ? "external" : "unknown";
}

// Follow actual source lines. A delivery can contain unrelated lines from several orders.
export function tradeHistory(activities: readonly Activity[], focus: Activity) {
  const index = new Map(activities.map((a) => [a.id, a]));
  function ancestors(a: Activity) {
    const ids = new Set<string>();
    for (const line of a.lines) {
      let ref = line.from;
      for (let depth = 0; ref && depth < 2; depth++) {
        // Supply → delivery → order is the longest valid chain.
        ids.add(ref.id);
        ref = index.get(ref.id)?.lines[ref.line]?.from;
      }
    }
    return ids;
  }
  const sources = ancestors(focus);
  return {
    parents: activities.filter((a) => sources.has(a.id)),
    children: activities.filter((a) => ancestors(a).has(focus.id)),
  };
}

export function remainingQuantity(activities: readonly Activity[], id: string, line: number) {
  const item = activities.find((a) => a.id === id)?.lines[line];
  requireFact(item, "document-link");
  let remaining = item.quantity;
  for (const a of activities)
    for (const l of a.lines) if (l.from?.id === id && l.from.line === line) remaining -= l.quantity;
  return remaining;
}

// Quantities are allocated at the immediate predecessor, so invoicing delivered units
// consumes the delivery, never the order a second time.
export const registerEvent = {
  id: "cz.trade.event",
  schema: BusinessEvent,
  sources: [law.acceptance, law.performance, law.document],
  run(activities: readonly Activity[], input: unknown) {
    const event = parseContract(BusinessEvent, input, "cz.trade.event");
    requireFact(event.buyer !== event.seller, "document-inconsistent");
    requireFact(
      !activities.some(
        (a) =>
          a.kind === event.kind && a.number === event.number && a.seller === event.seller && a.buyer === event.buyer,
      ),
      "duplicate-document",
    );
    const used = new Map<string, number>();
    for (const line of event.lines) {
      if (!line.from) continue;
      const { id, line: index } = line.from;
      const source = activities.find((a) => a.id === id);
      requireFact(
        source &&
          source.seller === event.seller &&
          source.buyer === event.buyer &&
          ((source.kind === "order" && event.kind !== "order") ||
            (source.kind === "delivery" && event.kind === "supply")),
        "document-link",
      );
      const item = source.lines[index];
      requireFact(
        item &&
          item.kind === line.kind &&
          item.description === line.description &&
          minor(item.unitNet) === minor(line.unitNet),
        "document-link",
      );
      const key = id + "/" + index;
      const total = (used.get(key) ?? 0) + line.quantity;
      requireFact(total <= remainingQuantity(activities, id, index), "document-over-limit");
      used.set(key, total);
    }
    return event;
  },
} as const;

export const activityFormats = {
  order: ["order", "order-confirmation", "advance", "invoice", "final"],
  delivery: ["delivery-note", "invoice", "final"],
  supply: ["invoice", "final", "correction", "receipt"],
} as const;
// This selects the document's primary counterpart. A related business event
// (e.g. delivery for an invoice) is provenance, not a financial record.
export function primaryEvidenceTarget(kind: EvidenceKind) {
  switch (kind) {
    case "unknown":
      return undefined;
    case "order":
    case "order-confirmation":
      return { type: "activity", kind: "order" } as const;
    case "delivery-note":
      return { type: "activity", kind: "delivery" } as const;
    default:
      return { type: "record", kind } as const;
  }
}
export function sameTarget(a: EvidenceTarget, b: EvidenceTarget) {
  return a.type === b.type && a.id === b.id;
}
export type EvidenceContext = {
  ico: string;
  dic?: string;
  records: readonly DocumentRow[];
  invoices?: readonly (Invoice | ReceivedInvoice)[];
  /** Immutable machine observations indexed by original file, never by attachment order. */
  transcriptions?: ReadonlyMap<string, Observation>;
  /** Old archives could be restored. Apply removals after replaying that history. */
  replay?: boolean;
};

// Keep the event log intact. A removed upload takes its original file out of every
// description, while other uploads merely referenced by the removed document survive.
export function withoutRemovedEvidence(state: EvidenceState): EvidenceState {
  const removed = new Set(state.documents.filter((doc) => doc.status === "archived").map((doc) => doc.id));
  if (!removed.size) return state;
  const files = new Set<string>();
  for (const { id, action } of state.history) {
    if (action.type === "upload" && removed.has(id)) files.add(action.file.id);
  }
  const result: EvidenceState = {
    ...state,
    artifacts: state.artifacts.filter((file) => !files.has(file.id)),
    documents: state.documents.map((doc) => {
      if (removed.has(doc.id)) return { id: doc.id, status: "archived", data: doc.data, links: [], files: [] };
      if (!doc.files.some((id) => files.has(id))) return doc;
      return { ...doc, files: doc.files.filter((id) => !files.has(id)) };
    }),
  };
  if (state.pendingFiles) {
    result.pendingFiles = state.pendingFiles.filter((id) => !files.has(id));
    if (!result.pendingFiles.length) delete result.pendingFiles;
  }
  return result;
}

// Removing a supporting document doesn't undo an invoice already issued for a supply.
export function invoicedSupply(state: EvidenceState, supply: string) {
  return state.history.some(({ action }) => action.type === "invoice" && action.supply === supply);
}

// A late scan cannot change identifiers used to validate an existing relationship.
// The original transcription remains available separately with all these fields.
export function evidenceTranscriptions(
  entries: readonly EvidenceEntry[],
  results: ReadonlyMap<string, { at: number; data: Observation }>,
) {
  const defaults = new Map<string, Observation>();
  const originals = new Map<string, string>();
  for (const { id, action, at } of entries) {
    if (action.type === "upload") {
      const file = action.file.id;
      const result = results.get(file);
      if (result) {
        originals.set(id, file);
        defaults.set(file, result.data);
      }
    } else if ("document" in action) {
      const file = action.document && originals.get(action.document);
      if (!file || at >= results.get(file)!.at) continue;
      const current = defaults.get(file)!;
      if (action.type === "link" || action.type === "propose" || action.type === "register") {
        const { seller, buyer, number, ...unbound } = current;
        defaults.set(file, unbound);
      } else if (action.type === "correct" && action.addedLines?.length) {
        // A retry after manual entry must not prepend scanned rows and shift later correction indices.
        const { lines, ...header } = current;
        defaults.set(file, header);
      }
    }
  }
  return defaults;
}

function recognizedDefaults(scan: Observation, record?: Observation): Observation {
  const data = recognitionObservation(scan);
  return record ? { ...data, ...record } : data;
}
type Correction = Extract<EvidenceAction, { type: "correct" }>;

/** Match decisions before deletions shift row positions. Blank overrides must be explicit. */
export function unresolvedAfterCorrection(paths: readonly string[], action: Correction): string[] {
  const changed = new Map(action.lineChanges?.map(({ index, changes }) => [index, changes]));
  const removed = new Set(action.removedLines);
  function decided(fields: Record<string, string | undefined> | undefined, key: string) {
    if (!fields || !Object.hasOwn(fields, key)) return false;
    const value = fields[key];
    return (value === "" && key !== "description") || !!value?.trim();
  }
  return paths.filter((path) => {
    const [, field, index, cell] = path.split("/");
    if (field !== "lines") return !decided(action.changes, field);
    return !removed.has(Number(index)) && !decided(changed.get(Number(index)), cell);
  });
}

const optionalHeaders = Observation.omit({ kind: true, lines: true }).keyof().options;
const optionalCells = Observation.shape.lines.unwrap().element.omit({ description: true }).keyof().options;

// Empty HTML inputs for unobserved values are not overrides. Clearing an existing value is.
function changedFields<T extends Record<string, string | undefined>>(before: T, after: T) {
  const changes: Partial<T> = {};
  for (const key in after) {
    if (after[key] !== undefined && after[key] !== (before[key] ?? "")) changes[key] = after[key];
  }
  return changes;
}

// Without a row map, existing positions are retained and only the tail can be added or removed.
// A map identifies surviving rows in order and uses null for appended rows.
export function correctObservation(
  doc: EvidenceDocument,
  values: Observation,
  files: string[],
  sourceIndices?: readonly (number | null)[],
  explicitEmpty?: ReadonlySet<string>,
): Correction | undefined {
  const { lines: original = [], ...before } = doc.data;
  const blanks = new Set(doc.unresolved?.filter((path) => explicitEmpty?.has(path)));
  const { lines = blanks.size ? original : undefined, ...after } = values;
  const changes = changedFields(before, after);
  if (blanks.has("/kind") && after.kind === "unknown") changes.kind = "unknown";
  for (const key of optionalHeaders) if (!after[key] && blanks.has("/" + key)) changes[key] = "";
  const lineChanges: NonNullable<Correction["lineChanges"]> = [];
  const removedLines: number[] = [];
  const addedLines: NonNullable<Correction["addedLines"]> = [];
  if (lines) {
    requireFact(lines.length <= observationLineLimit, "document-over-limit", "lines");
    requireFact(!sourceIndices || sourceIndices.length === lines.length, "document-link", "lines");
    let next = 0;
    for (const [position, line] of lines.entries()) {
      const index = sourceIndices ? sourceIndices[position] : position < original.length ? position : null;
      if (index === null) {
        const { description, ...optional } = line;
        addedLines.push({ description, ...changedFields({}, optional) });
        continue;
      }
      requireFact(!addedLines.length && Number.isInteger(index) && index >= next && original[index], "document-link", "lines");
      while (next < index) removedLines.push(next++);
      const fields = changedFields(original[index], line);
      for (const key of optionalCells) if (!line[key] && blanks.has(`/lines/${index}/${key}`)) fields[key] = "";
      if (Object.keys(fields).length) lineChanges.push({ index, changes: fields });
      next = index + 1;
    }
    while (next < original.length) removedLines.push(next++);
  }
  if (
    !Object.keys(changes).length &&
    !lineChanges.length &&
    !removedLines.length &&
    !addedLines.length &&
    files.length === doc.files.length &&
    files.every((id, i) => doc.files[i] === id)
  )
    return;
  return {
    type: "correct",
    document: doc.id,
    changes,
    ...(lineChanges.length && { lineChanges }),
    ...(removedLines.length && { removedLines }),
    ...(addedLines.length && { addedLines }),
    files,
  };
}

function correctedObservation(data: Observation, action: Correction): Observation {
  const corrected = { ...data, ...action.changes };
  if (action.lineChanges?.length || action.removedLines?.length || action.addedLines?.length) {
    const lines = [...(data.lines ?? [])];
    const removed = new Set(action.removedLines);
    requireFact(
      removed.size === (action.removedLines?.length ?? 0) && [...removed].every((index) => lines[index]),
      "document-link",
      "removedLines",
    );
    const seen = new Set<number>();
    for (const { index, changes } of action.lineChanges ?? []) {
      requireFact(lines[index] && !seen.has(index) && !removed.has(index), "document-link", "lineChanges");
      seen.add(index);
      lines[index] = { ...lines[index], ...changes };
    }
    const remaining = lines.filter((_, index) => !removed.has(index));
    corrected.lines = remaining.concat(action.addedLines ?? []);
    requireFact(corrected.lines.length <= observationLineLimit, "document-over-limit", "addedLines");
  }
  return corrected;
}

function requireRecognitionFinished(state: EvidenceState, action: EvidenceEntry["action"]) {
  if (!state.pendingFiles?.length) return;
  const source =
    action.type === "decide"
      ? state.proposals.find((proposal) => proposal.id === action.proposal)?.document
      : "document" in action
        ? action.document
        : undefined;
  const doc = source && state.documents.find((item) => item.id === source);
  const pending = (file: string) => state.pendingFiles!.includes(file);
  requireFact(
    !(doc && doc.files.some(pending)) && !("files" in action && action.files.some(pending)),
    "recognition-pending",
  );
}
// Compare the same domestic identifiers for both creating and linking a record.
// Unknown parties leave either direction available. Compare IČO and DIČ separately.
export function matchesEvidenceDirection(
  data: Observation,
  company: Pick<EvidenceContext, "ico" | "dic">,
  direction: Direction,
  party?: Party,
) {
  const currency = data.currency?.trim().toUpperCase();
  if (currency && currency !== "CZK" && currency !== "KČ") return false;
  function matches(own: boolean, ico?: string, vatId?: string) {
    const expected = own ? company : party;
    if (
      ico &&
      (!Ico.safeParse(ico).success || (ico === company.ico) !== own || (expected?.ico && expected.ico !== ico))
    )
      return false;
    if (!vatId) return true;
    const dic = Dic.safeParse(vatId);
    return (
      dic.success &&
      (!company.dic || (dic.data === company.dic) === own) &&
      (!expected?.dic || dic.data === expected.dic)
    );
  }
  const issued = direction === "issued";
  return (
    !(issued && (data.kind === "receipt" || data.kind === "other")) &&
    matches(issued, data.seller, data.sellerVatId) &&
    matches(issued, data.issuer, data.issuerVatId) &&
    matches(!issued, data.buyer, data.buyerVatId) &&
    matches(!issued, data.recipient, data.recipientVatId)
  );
}
export function compatible(data: Observation, target: EvidenceTarget, state: EvidenceState, ctx: EvidenceContext) {
  if (target.type === "activity") {
    const a = state.activities.find((a) => a.id === target.id);
    return (
      !!a &&
      activityFormats[a.kind].some((k) => k === data.kind) &&
      (!data.seller || data.seller === a.seller) &&
      (!data.buyer || data.buyer === a.buyer)
    );
  }
  const row = ctx.records.find((r) => r.id === target.id);
  if (!row || row.kind !== data.kind || (data.number && data.number !== (row.document || row.number))) return false;
  if (!ctx.replay) return matchesEvidenceDirection(data, ctx, row.direction, row.party);
  // Replay uses the original link rules. A later scan or VAT registration must not invalidate history.
  const issued = row.direction === "issued";
  const own = issued ? data.seller : data.buyer,
    other = issued ? data.buyer : data.seller;
  return (!own || own === ctx.ico) && (!other || ((!row.party.ico || other === row.party.ico) && other !== ctx.ico));
}
export function canLink(doc: EvidenceDocument, target: EvidenceTarget, state: EvidenceState, ctx: EvidenceContext) {
  if (doc.status === "archived" || doc.unresolved?.length) return false;
  if (!compatible(doc.data, target, state, ctx) || doc.links.some((t) => sameTarget(t, target))) return false;
  if (target.type === "record" && (target.id === doc.attachedTo || doc.links.some((t) => t.type === "record")))
    return false;
  if (!doc.links.length) return true;
  const all = [...doc.links, target];
  const activities = state.activities.filter((a) => all.some((t) => t.type === "activity" && t.id === a.id));
  const first = activities[0];
  if (activities.some((a) => a.buyer !== first.buyer || a.seller !== first.seller)) return false;
  const record = all.find((t) => t.type === "record");
  return !record || !first || compatible({ ...doc.data, buyer: first.buyer, seller: first.seller }, record, state, ctx);
}
function validateLink(doc: EvidenceDocument, target: EvidenceTarget, state: EvidenceState, ctx: EvidenceContext) {
  requireFact(!doc.unresolved?.length, "recognition-unresolved");
  requireFact(canLink(doc, target, state, ctx), "document-link");
}
const linkFields = [
  "kind", "number", "currency", "seller", "buyer", "issuer", "recipient",
  "sellerVatId", "buyerVatId", "issuerVatId", "recipientVatId",
] as const;
const Envelope = z.strictObject({
  id: z.uuid(),
  actor: z.string().min(1),
  at: z.int().nonnegative(),
  action: z.union([
    EvidenceAction,
    z.strictObject({ type: z.literal("invoice"), supply: z.uuid(), record: z.string() }),
    z.strictObject({
      type: z.literal("upload"),
      file: Artifact,
      record: z.string().min(1).max(100).optional(),
      origin: z.literal("backfill").optional(),
    }),
  ]),
});
function checkFiles(state: EvidenceState, files: string[]) {
  requireFact(
    new Set(files).size === files.length && files.every((id) => state.artifacts.some((a) => a.id === id)),
    "document-link",
  );
}
export function linkedPerspective(doc: EvidenceDocument, state: EvidenceState, ctx: EvidenceContext) {
  const event = state.activities.find((a) => doc.links.some((t) => t.type === "activity" && t.id === a.id));
  const row =
    ctx.records.find((r) => doc.links.some((t) => t.type === "record" && t.id === r.id)) ??
    ctx.records.find((r) => r.id === doc.attachedTo);
  const issued = row?.direction === "issued";
  return documentPerspective(
    {
      ...doc.data,
      seller: doc.data.seller || event?.seller || (issued ? ctx.ico : row?.party.ico),
      buyer: doc.data.buyer || event?.buyer || (issued ? row?.party.ico : row && ctx.ico),
    },
    ctx.ico,
  );
}
function invalidateSuggestions(state: EvidenceState, document: string) {
  return state.proposals.map((p) =>
    p.document === document && p.status === "pending" ? { ...p, status: "superseded" as const } : p,
  );
}
export const processEvidence = {
  id: "cz.evidence.review",
  schema: EvidenceAction,
  sources: [law.evidenceBasis, law.document, law.authenticity, law.acceptance, law.corrections],
  run(state: EvidenceState, input: EvidenceEntry, ctx: EvidenceContext): EvidenceState {
    const entry = parseContract(Envelope, input, "cz.evidence.review");
    const { id, action: a } = entry;
    requireFact(!state.history.some((e) => e.id === id), "duplicate-document");
    requireRecognitionFinished(state, a);
    const next = { ...state, history: [...state.history, entry] };
    function add(data: Observation, files: string[], generatedFrom?: string): EvidenceState {
      const doc: EvidenceDocument = { id, data, files, status: "pending", links: [] };
      if (generatedFrom) {
        doc.generatedFrom = generatedFrom;
        doc.status = "reviewed";
        const target = { type: "activity", id: generatedFrom } as const;
        validateLink(doc, target, state, ctx);
        doc.links.push(target);
      }
      return { ...next, documents: [...state.documents, doc] };
    }
    switch (a.type) {
      case "register": {
        const activities = [...state.activities, { ...registerEvent.run(state.activities, a.event), id }];
        if (!a.document) return { ...next, activities };
        const original = state.documents.find((d) => d.id === a.document);
        requireFact(original && original.status !== "archived", "document-link");
        const target = { type: "activity", id } as const;
        validateLink(original, target, { ...state, activities }, ctx);
        return {
          ...next,
          activities,
          documents: state.documents.map((d) => (d === original ? { ...d, links: [...d.links, target] } : d)),
          proposals: invalidateSuggestions(state, original.id),
        };
      }
      case "upload": {
        requireFact(!state.artifacts.some((f) => f.id === a.file.id), "duplicate-document");
        const artifacts = [...state.artifacts, a.file];
        const scan = ctx.transcriptions?.get(a.file.id);
        if (!a.record) return { ...add(scan ? recognizedDefaults(scan) : { kind: "unknown" }, [a.file.id]), artifacts };
        const row = ctx.records.find((r) => r.id === a.record);
        requireFact(row?.direction === "received" && id === a.file.id, "document-link");
        const record = { kind: row.kind, ...(row.document && { number: row.document }) };
        const result = add(scan ? recognizedDefaults(scan, record) : record, [a.file.id]);
        const doc = result.documents.at(-1)!;
        doc.attachedFile = a.file.id;
        doc.attachedTo = row.id;
        return { ...result, artifacts };
      }
      case "capture":
        checkFiles(state, a.files);
        return add(a.data, a.files);
      case "invoice": {
        const source = state.activities.find((event) => event.id === a.supply && event.kind === "supply");
        const invoice = ctx.invoices?.find((i) => i.id === a.record);
        requireFact(
          source &&
            invoice &&
            !invoicedSupply(state, source.id) &&
            !state.documents.some(
              (d) =>
                d.status !== "archived" &&
                d.data.kind === "invoice" &&
                d.links.some((t) => t.type === "activity" && t.id === source.id) &&
                d.links.some((t) => t.type === "record"),
            ),
          "document-link",
        );
        const received = "supplier" in invoice;
        const lines = received ? invoice.lines : invoice.items;
        requireFact(
          (received ? invoice.supplier.ico : invoice.issuer.ico) === source.seller &&
            (received ? invoice.recipient.ico : invoice.buyer.ico) === source.buyer &&
            invoice.suppliedOn === source.date &&
            lines?.length === source.lines.length &&
            lines.every((l, i) => {
              const expected = source.lines[i];
              return (
                l.quantity === expected.quantity &&
                l.description === expected.description &&
                minor(l.unitNet) === minor(expected.unitNet) &&
                (!("kind" in l) || l.kind === expected.kind)
              );
            }),
          "document-inconsistent",
        );
        const result = add(
          {
            kind: "invoice",
            number: received ? invoice.document : invoice.number,
            date: invoice.issuedOn,
            seller: source.seller,
            buyer: source.buyer,
            amount: invoiceTotal(invoice),
          },
          [],
          source.id,
        );
        const generated = result.documents.at(-1)!;
        const target = { type: "record", id: invoice.id } as const;
        validateLink(generated, target, state, ctx);
        generated.links.push(target);

        return result;
      }
      case "generate": {
        const source = state.activities.find((s) => s.id === a.activity);
        requireFact(source && source.kind === (a.format === "delivery-note" ? "delivery" : "order"), "document-link");
        requireFact(
          !state.documents.some((d) => d.status !== "archived" && d.generatedFrom === source.id && d.data.kind === a.format),
          "duplicate-document",
        );
        return add(
          { kind: a.format, number: a.number, date: a.date, seller: source.seller, buyer: source.buyer },
          [],
          source.id,
        );
      }
    }
    const proposal =
      a.type === "decide" ? state.proposals.find((p) => p.id === a.proposal && p.status === "pending") : undefined;
    const doc = state.documents.find((d) => d.id === (a.type === "decide" ? proposal?.document : a.document));
    requireFact(doc, "document-link");
    function update(updated: EvidenceDocument, invalidate = true): EvidenceState {
      return {
        ...next,
        documents: state.documents.map((d) => (d === doc ? updated : d)),
        proposals: state.proposals.map((p) => {
          if (p === proposal && a.type === "decide") return { ...p, status: a.accept ? "accepted" : "rejected" };
          if (invalidate && p.document === updated.id && p.status === "pending") return { ...p, status: "superseded" };
          return p;
        }),
      };
    }
    if (a.type === "review") {
      requireFact(ctx.replay || doc.status !== "archived", "document-link");
      requireFact(a.status !== "reviewed" || !doc.unresolved?.length, "recognition-unresolved");
      const reviewed = update({ ...doc, status: a.status }, a.status === "archived");
      return a.status === "archived" && !ctx.replay ? withoutRemovedEvidence(reviewed) : reviewed;
    }
    requireFact(doc.status !== "archived", "document-link");
    if (a.type === "revise" || a.type === "correct") {
      checkFiles(state, a.files);
      requireFact(!doc.generatedFrom && (!doc.attachedFile || a.files.includes(doc.attachedFile)), "document-link");
      if (doc.unresolved?.length)
        requireFact(
          a.type === "correct" && !unresolvedAfterCorrection(doc.unresolved, a).length,
          "recognition-unresolved",
        );
      const data = a.type === "revise" ? a.data : correctedObservation(doc.data, a);
      // The aligned transcription can contain blank descriptions and up to twice the final line limit.
      if (doc.unresolved?.length) parseContract(Observation, data, "cz.evidence.review");
      const revised: EvidenceDocument = { ...doc, data, files: a.files, status: "pending", links: [] };
      delete revised.unresolved;
      // Editing an unrelated field must remain possible for documents linked under older rules.
      if (doc.links.length && linkFields.every((key) => data[key] === doc.data[key]))
        return update({ ...revised, links: doc.links });
      for (const target of doc.links) {
        validateLink(revised, target, state, ctx);
        revised.links.push(target);
      }
      return update(revised);
    }
    if (a.type === "unlink") {
      requireFact(
        doc.links.some((t) => sameTarget(t, a.target)) &&
          !(a.target.type === "record" && doc.generatedFrom && doc.data.kind === "invoice") &&
          !(a.target.type === "activity" && doc.generatedFrom === a.target.id),
        "document-link",
      );
      return update({ ...doc, links: doc.links.filter((t) => !sameTarget(t, a.target)), status: "pending" });
    }
    if (a.type === "decide" && !a.accept) return update(doc, false);
    const target = a.type === "decide" ? proposal!.target : a.target;
    validateLink(doc, target, state, ctx);
    if (a.type === "propose") {
      requireFact(
        !state.proposals.some((p) => p.document === doc.id && p.status === "pending" && sameTarget(p.target, target)),
        "duplicate-document",
      );
      return {
        ...next,
        proposals: [...state.proposals, { id, document: doc.id, target, reason: a.reason, status: "pending" }],
      };
    }
    return update({ ...doc, links: [...doc.links, target] });
  },
} as const;
