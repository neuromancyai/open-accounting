import { ChangeSet, type Effect, type Preview, type WorkState } from "../entity/work.js";
import { matchesEvidenceDirection, processEvidence, remainingQuantity } from "./evidence.js";
import type { EvidenceDocument, EvidenceEntry, EvidenceState } from "../entity/evidence.js";
import { Direction, DocumentKind } from "../entity/document.js";
import type { Party } from "../entity/party.js";
import { ContractError, requireFact, parseContract } from "../diagnostics.js";
import { execute, type Command } from "./execute.js";
import { documentRows, pinDocumentLinks, saveContact } from "./document.js";
import { pinNumberSeries } from "./numbering.js";
import { law } from "../statutes/index.js";
import type { Book } from "../entity/book.js";
import { outstanding } from "./settle.js";

export function commandResult(book: Book, type: Command["type"]) {
  return (
    type === "document"
      ? book.supporting!
      : type === "advance"
        ? book.advances!
        : type === "issue"
          ? book.invoices
          : type === "receive"
            ? book.purchases!
            : book.receipts
  ).at(-1)!;
}
export function evidenceContext(book: Book) {
  return {
    ico: book.company.ico,
    dic: book.company.dic,
    records: documentRows(book),
    invoices: [...book.invoices, ...(book.purchases ?? [])],
  };
}
export function evidenceDirections(doc: EvidenceDocument, company: Book["company"], party?: Party): Direction[] {
  const { data } = doc;
  if (
    doc.status === "archived" ||
    doc.unresolved?.length ||
    doc.attachedTo ||
    doc.links.some((target) => target.type === "record") ||
    !DocumentKind.safeParse(data.kind).success
  )
    return [];
  return Direction.options.filter((direction) => matchesEvidenceDirection(data, company, direction, party));
}
export function evidenceEffect(state: EvidenceState, after: EvidenceState, entry: EvidenceEntry): Effect {
  const { action: a, id } = entry;
  const proposal = a.type === "decide" ? state.proposals.find((p) => p.id === a.proposal) : undefined;
  const document = ("document" in a ? a.document : proposal?.document) ?? id;
  const read = (s: EvidenceState) => ({
    document: s.documents.find((d) => d.id === document),
    event: s.activities.find((e) => e.id === id),
    proposal: s.proposals.find((p) => p.id === (proposal?.id ?? id)),
    file: a.type === "upload" ? s.artifacts.find((f) => f.id === a.file.id) : undefined,
  });
  const inputs =
    a.type === "register"
      ? a.event.lines.flatMap((l) =>
          l.from ? [{ ...l.from, remaining: remainingQuantity(state.activities, l.from.id, l.from.line) }] : [],
        )
      : undefined;
  return {
    operation: id,
    kind: a.type,
    target: a.type === "register" ? id : document,
    before: read(state),
    after: read(after),
    inputs,
  };
}
// Ordered operations form a DAG. IDs for new contacts and evidence are reserved
// by the caller so subsequent operations can reference them during preview.
export const simulate = {
  id: "cz.work.simulate",
  schema: ChangeSet,
  sources: [law.evidenceBasis, law.document, law.corrections],
  run(initial: WorkState, input: unknown, actor: string, at: number) {
    const change = parseContract(ChangeSet, input, "cz.work.simulate");
    let { book, contacts, evidence } = initial;
    const seen = new Set<string>();
    const effects: Effect[] = [];
    const sources = change.sources.map((id) => {
      const doc = evidence.documents.find((d) => d.id === id);
      requireFact(doc && doc.status !== "archived", "document-link");
      return doc;
    });
    const records: { id: string; command: Command; result: ReturnType<typeof commandResult> }[] = [];
    function applyEvidence(entry: EvidenceEntry, context = evidenceContext(book)) {
      const next = processEvidence.run(evidence, entry, context);
      effects.push(evidenceEffect(evidence, next, entry));
      evidence = next;
    }
    for (const [index, op] of change.operations.entries()) {
      const { command: c, id } = op;
      try {
        requireFact(
          !seen.has(id) && (!op.dependsOn || op.dependsOn.every((dep) => seen.has(dep))),
          "invalid-dependency",
        );
        seen.add(id);
        if (c.type === "evidence") {
          applyEvidence({ id, actor, at, action: c.data });
          continue;
        }
        if (c.type === "contact") {
          const key = c.id ?? id,
            previous = contacts.find((p) => p.id === key);
          requireFact(c.id ? !!previous : !previous, "document-link");
          const next = { ...saveContact.run(contacts, c.data, c.id), id: key };
          contacts = [...contacts.filter((p) => p.id !== key), next];
          effects.push({ operation: id, kind: "contact", target: key, before: previous ?? null, after: next });
          continue;
        }
        const next = execute(book, c, initial.postingPresets, initial);
        const result = commandResult(next, c.type);
        let inputs: unknown;
        if ("reference" in result) {
          const invoice = book.invoices.find((i) => i.id === result.invoiceId)!;
          inputs = { outstanding: outstanding(book, invoice) };
        } else {
          if (initial.series) pinNumberSeries(book, initial.series, c, result);
          const party = "party" in result ? result.party : "buyer" in result ? result.buyer : result.supplier;
          const direction = "direction" in result ? result.direction : "buyer" in result ? "issued" : "received";
          inputs = pinDocumentLinks(party, direction, result, contacts, initial.bankAccounts ?? []);
        }
        effects.push({ operation: id, kind: c.type, target: result.id, before: null, after: result, inputs });
        records.push({ id, command: c, result });
        book = next;
        if ("evidenceId" in c && c.evidenceId) {
          requireFact(!("supplyId" in c && c.supplyId), "document-link", "evidenceId");
          const doc = evidence.documents.find((d) => d.id === c.evidenceId);
          const context = evidenceContext(book);
          const row = context.records.find((r) => r.id === result.id);
          // Check the ordinary link first so a pending scan reports its processing lock.
          const target = { type: "record", id: result.id } as const;
          applyEvidence({ id, actor, at, action: { type: "link", document: c.evidenceId, target } }, context);
          // Both immediate saves and task proposals must use a reviewed source.
          // A correction resets this state. Reviewing the transcription never posts anything.
          requireFact(doc?.status === "reviewed", "evidence-review-required", "evidenceId");
          requireFact(
            doc && row && evidenceDirections(doc, book.company, row.party).includes(row.direction),
            "document-link",
            "evidenceId",
          );
        } else if ("supplyId" in c && c.supplyId)
          applyEvidence({ id, actor, at, action: { type: "invoice", supply: c.supplyId, record: result.id } });
      } catch (e) {
        if (!(e instanceof ContractError)) throw e;
        throw new ContractError(
          e.code,
          e.field,
          e.issues.map((i) => ({ ...i, pointer: "/operations/" + index + "/command" + i.pointer })),
          e.malformed,
        );
      }
    }
    const preview: Preview = { sources, effects };
    return {
      state: {
        book, contacts, evidence,
        bankAccounts: initial.bankAccounts, series: initial.series, postingPresets: initial.postingPresets,
        postingDefaults: initial.postingDefaults,
      },
      preview,
      records,
      entries: evidence.history.slice(initial.evidence.history.length),
    };
  },
} as const;
