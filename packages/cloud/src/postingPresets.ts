import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { raw } from "@mikro-orm/core";
import { z } from "zod";
import {
  parseContract, PostingPreset, postingPresetInputForChart, PostingPresetRef,
} from "@open-accounting/ontology";
import type { DocumentSettings, PostingPresetChange, PostingPresetHistoryEntry } from "./api.js";
import { check, companyDocuments, subjectAccess, type Account, type EM } from "./db.js";
import { direct, WorkLog } from "./workTables.js";

function changeSchema({ chartOfAccounts, postingDefaults }: DocumentSettings) {
  const data = postingPresetInputForChart(chartOfAccounts, postingDefaults);
  return z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("create"), data }),
    z.strictObject({ type: z.literal("update"), ...PostingPresetRef.shape, data }),
    z.strictObject({ type: z.literal("retire"), ...PostingPresetRef.shape }),
  ]);
}

export async function updatePostingPreset(em: EM, account: Account, subject: string, input: unknown) {
  return em.transactional(async (tx) => {
    const { role, unit } = await subjectAccess(tx, account, subject, true);
    check(role === "owner", 403, "owner-required");
    const documents = companyDocuments(unit.identity.documents);
    const change: PostingPresetChange = parseContract(changeSchema(documents), input);
    const active = documents.postingPresets;
    const id = change.type === "create" ? randomUUID() : change.id;
    const index = active.findIndex((preset) => preset.id === id);
    const before = active[index] ?? null;
    if (change.type !== "create") check(before?.revision === change.revision, 409, "posting-preset-changed");
    if (change.type !== "retire") {
      const { name, direction } = change.data;
      check(!before || before.direction === direction, 409, "posting-preset-changed");
      check(!active.some((p) => p.id !== id && p.direction === direction &&
        p.name.toLocaleLowerCase("cs-CZ") === name.toLocaleLowerCase("cs-CZ")), 409, "duplicate-posting-preset");
    }
    const after = change.type === "retire" ? null : { ...change.data, id, revision: (before?.revision ?? 0) + 1 };
    if (before && after && isDeepStrictEqual(before, { ...after, revision: before.revision })) return active;

    // Only the active versions are selectable. The committed log retains both sides of each edit.
    const postingPresets = active.slice();
    if (!after) postingPresets.splice(index, 1);
    else if (before) postingPresets[index] = after;
    else postingPresets.push(after);
    direct(tx, account, subject, "posting-preset", id, before, after);
    unit.identity = { ...unit.identity, documents: { ...documents, postingPresets } };
    return postingPresets;
  });
}

export async function postingPresetHistory(em: EM, account: Account, subject: string, presetId: string) {
  const { unit } = await subjectAccess(em, account, subject);
  const id = parseContract(z.uuid(), presetId);
  const rows = await em.find(
    WorkLog,
    {
      subject,
      phase: "committed",
      [raw("JSON_CONTAINS(snapshot, JSON_OBJECT('kind', 'posting-preset', 'target', ?), '$.preview.effects')", [id])]: 1,
    },
    { orderBy: { seq: "asc" } },
  );
  const entries: PostingPresetHistoryEntry[] = [];
  for (const { actor, time, snapshot } of rows) {
    for (const effect of snapshot.preview?.effects ?? []) {
      if (effect.kind !== "posting-preset" || effect.target !== id) continue;
      const before = effect.before ? PostingPreset.parse(effect.before) : null;
      if (!entries.length && before) entries.push({ type: "initial", after: before });
      if (effect.after) entries.push({ type: "change", actor, time, before, after: PostingPreset.parse(effect.after) });
      else if (before) entries.push({ type: "retired", actor, time, before, after: null });
    }
  }
  if (!entries.length) {
    const initial = companyDocuments(unit.identity.documents).postingPresets.find((p) => p.id === id);
    check(initial, 404, "unknown-posting-preset");
    entries.push({ type: "initial", after: initial });
  }
  return entries;
}
