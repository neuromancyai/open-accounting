import { raw } from "@mikro-orm/core";
import { isDeepStrictEqual } from "node:util";
import { defaultSeries, documentTypeToken, numberedKinds, NumberSeries, type NumberRule } from "@open-accounting/ontology";
import type { Actor, NumberSeriesHistoryEntry } from "./api.js";
import type { EM } from "./db.js";
import { WorkLog } from "./workTables.js";

function defaultKinds(series: NumberSeries, rule: NumberRule) {
  return numberedKinds.filter((kind) =>
    series.find((r) => r.direction === rule.direction && r.kinds.includes(kind))?.id === rule.id);
}

function definition(series: NumberSeries, { version, ...rule }: NumberRule) {
  return {
    ...rule,
    kinds: [...rule.kinds].sort(),
    counterScope: rule.counterScope ?? (rule.template.includes(documentTypeToken) ? "perType" : "shared"),
    defaultKinds: defaultKinds(series, rule),
  };
}

// Only a change to the rule or its defaults creates a new version. The last
// version of a deleted id remains reserved if that id is ever used again.
export function versionSeries(
  before: NumberSeries, next: NumberSeries, versions?: ReadonlyMap<string, number>,
): NumberSeries {
  return next.map((rule) => {
    const prior = before.find((r) => r.id === rule.id);
    const last = versions?.get(rule.id) ?? 0;
    const active = prior?.version ?? (prior ? last || 1 : 0);
    const same = prior && isDeepStrictEqual(definition(before, prior), definition(next, rule));
    return { ...rule, version: same ? active : Math.max(active, last) + 1 };
  });
}

function settings(value: unknown) {
  if (!value || typeof value !== "object" || !("series" in value)) return;
  return NumberSeries.safeParse(value.series).data;
}

function snapshot(series: NumberSeries, id: string) {
  const rule = series.find((r) => r.id === id);
  return rule ? { ...rule, defaultKinds: defaultKinds(series, rule) } : null;
}

type Edit = { seq: number; actor: Actor; time: number; before: NumberSeries; after: NumberSeries };

// Settings and financial effects share one commit order. BookRecord.seq is unrelated.
export async function legacySeriesByRecord(
  em: EM, subject: string, history: Awaited<ReturnType<typeof loadSeriesHistory>>,
) {
  const rows = await em.execute<{ seq: number; target: string }[]>(
    `SELECT w.seq, e.target
       FROM work_revision w CROSS JOIN JSON_TABLE(w.snapshot, '$.preview.effects[*]'
         COLUMNS(kind VARCHAR(32) PATH '$.kind', target VARCHAR(100) PATH '$.target')) e
       WHERE w.subject = ? AND w.phase = 'committed' AND e.kind IN ('issue', 'receive', 'advance', 'document')`,
    [subject],
  );
  return new Map(rows.map(({ seq, target }) => [target, history.at(seq)]));
}

export async function loadSeriesHistory(em: EM, subject: string, currentSeries: NumberSeries) {
  const rows = await em.find(
    WorkLog,
    {
      subject,
      phase: "committed",
      [raw("JSON_CONTAINS(snapshot, JSON_OBJECT('kind', 'settings'), '$.preview.effects')")]: 1,
    },
    { orderBy: { seq: "asc" } },
  );
  const versions = new Map<string, number>();
  const edits: Edit[] = [];
  let active: NumberSeries | undefined;
  // Only legacy snapshots need inferred versions. Stored versions are authoritative.
  function restore(before: NumberSeries, saved: NumberSeries) {
    return versionSeries(before, saved, versions).map((rule, index) => {
      const version = saved[index].version ?? rule.version!;
      versions.set(rule.id, Math.max(version, versions.get(rule.id) ?? 0));
      return { ...rule, version };
    });
  }
  for (const { seq, actor, time, snapshot } of rows) {
    for (const effect of snapshot.preview?.effects ?? []) {
      if (effect.kind !== "settings" || effect.target !== subject) continue;
      const saved = settings(effect.after);
      if (!saved) continue;
      const before: NumberSeries = active ?? restore([], settings(effect.before) ?? defaultSeries());
      const after = restore(before, saved);
      if (!isDeepStrictEqual(before, after)) edits.push({ seq, actor, time, before, after });
      active = after;
    }
  }
  const current: NumberSeries = restore(active ?? [], currentSeries);
  function entries(id: string) {
    const result: NumberSeriesHistoryEntry[] = [];
    const initial = snapshot(edits[0]?.before ?? current, id);
    if (initial) result.push({ type: "initial", after: initial });
    for (const edit of edits) {
      const { actor, time } = edit;
      const before = snapshot(edit.before, id);
      const after = snapshot(edit.after, id);
      if (before?.version === after?.version) continue;
      if (after) result.push({ type: "change", actor, time, before, after });
      else if (before) result.push({ type: "removed", actor, time, before, after: null });
    }
    return result;
  }
  return {
    current,
    versions,
    entries,
    at: (seq: number) => edits.find((edit) => edit.seq > seq)?.before ?? current,
  };
}
