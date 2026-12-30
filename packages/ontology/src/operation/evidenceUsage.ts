import type { EvidenceState, EvidenceTarget } from "../entity/evidence.js";

type TaskRef = { id: string; number: number };
type ChangeRef = { id: string; title: string };
export type EvidenceReferences = {
  tasks: Record<string, TaskRef[]>;
  changes?: Record<string, ChangeRef[]>;
  imports: Record<string, string[]>;
};
export type EvidenceUsage = {
  sorted: boolean;
  tasks: TaskRef[];
  changes: ChangeRef[];
  imports: string[];
  links: EvidenceTarget[];
};

// Index direct references by file first. Sharing a scan with another description
// conveys usage of that scan, never of unrelated scans attached to the description.
export function evidenceUsage(state: EvidenceState, references: EvidenceReferences) {
  const byFile = new Map<string, Set<string>>();
  const attachments = new Map<string, string>();
  const active = state.documents.filter((doc) => doc.status !== "archived");
  const byId = new Map(active.map((doc) => [doc.id, doc]));
  for (const doc of active) {
    if (doc.attachedFile && doc.attachedTo) attachments.set(doc.attachedFile, doc.attachedTo);
    if (!doc.links.length && !references.tasks[doc.id]?.length && !references.changes?.[doc.id]?.length) continue;
    for (const file of doc.files) {
      const users = byFile.get(file) ?? new Set<string>();
      users.add(doc.id);
      byFile.set(file, users);
    }
  }
  const result = new Map<string, EvidenceUsage>();
  for (const doc of active) {
    const sources = new Set([doc.id]);
    const imports = new Set<string>();
    const links = new Map<string, EvidenceTarget>();
    for (const file of doc.files) {
      const record = attachments.get(file);
      if (record) links.set("record/" + record, { type: "record", id: record });
      for (const source of byFile.get(file) ?? []) sources.add(source);
      for (const name of references.imports[file] ?? []) imports.add(name);
    }
    const tasks = new Map<string, TaskRef>();
    const changes = new Map<string, ChangeRef>();
    for (const source of sources) {
      for (const task of references.tasks[source] ?? []) tasks.set(task.id, task);
      for (const change of references.changes?.[source] ?? []) changes.set(change.id, change);
      for (const link of byId.get(source)!.links) links.set(link.type + "/" + link.id, link);
    }
    result.set(doc.id, {
      sorted: !!(links.size || tasks.size || changes.size || imports.size),
      links: [...links.values()],
      tasks: [...tasks.values()],
      imports: [...imports],
      changes: [...changes.values()],
    });
  }
  return result;
}
