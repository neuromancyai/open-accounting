import { raw } from "@mikro-orm/core";
import { Contact, parseContract } from "@open-accounting/ontology";
import { z } from "zod";
import type { ContactHistoryEntry } from "./api.js";
import { check, ContactRow, readContacts, subjectAccess, type Account, type EM } from "./db.js";
import { direct, WorkLog } from "./workTables.js";

const comment = z.strictObject({ text: z.string().trim().min(1, "required-text").max(2000, "text-too-long") });

async function loadContact(em: EM, account: Account, subject: string, id: string, writing = false) {
  await subjectAccess(em, account, subject, writing);
  const row = await em.findOne(ContactRow, { subject, id: parseContract(z.uuid(), id) });
  check(row && (!writing || row.deletedAt == null), 404, "unknown-contact");
  return (await readContacts(em, [row]))[0];
}

async function history(em: EM, subject: string, current: Contact): Promise<ContactHistoryEntry[]> {
  // Both direct edits and approved proposals record the same effects. Keep their commit
  // order, including multiple edits in one proposal, and never expose unrelated effects.
  const rows = await em.find(
    WorkLog,
    {
      subject,
      phase: "committed",
      [raw("JSON_CONTAINS(snapshot, JSON_OBJECT('target', ?), '$.preview.effects')", [current.id])]: 1,
    },
    { orderBy: { seq: "asc" } },
  );
  const entries: ContactHistoryEntry[] = [];
  let legacy: Contact | undefined;
  for (const { actor, time, snapshot } of rows) {
    for (const effect of snapshot.preview?.effects ?? []) {
      if (effect.target !== current.id) continue;
      if (effect.kind === "contact-comment") {
        entries.push({ type: "comment", actor, time, text: comment.parse(effect.after).text });
      } else if (effect.kind === "contact") {
        const before = effect.before ? Contact.parse(effect.before) : null;
        const after = Contact.parse(effect.after);
        if (after.revision === undefined) legacy = after;
        entries.push({ type: "change", actor, time, before, after });
      }
    }
  }
  // Only the last state before revision tracking is addressable as version one.
  const first = entries.find((entry) => entry.type === "change");
  const baseline = first ? first.before : current;
  if (legacy) legacy.revision = 1;
  else if (baseline && (baseline.revision ?? 1) === 1)
    entries.unshift({ type: "initial", after: { ...baseline, revision: 1 } });
  return entries.reverse();
}

export async function contactHistory(em: EM, account: Account, subject: string, contactId: string) {
  return history(em, subject, await loadContact(em, account, subject, contactId));
}

export async function commentContact(em: EM, account: Account, subject: string, contactId: string, body: unknown) {
  return em.transactional(async (tx) => {
    const contact = await loadContact(tx, account, subject, contactId, true);
    direct(tx, account, subject, "contact-comment", contact.id, null, parseContract(comment, body));
    await tx.flush();
    return history(tx, subject, contact);
  });
}
