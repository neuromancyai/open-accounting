import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import {
  bookWithoutInvoice, ContractError, issue, parseContract, pinDocumentLinks, pinNumberSeries, Purchase, receive, Sale,
  type Invoice, type ReceivedInvoice,
} from "@open-accounting/ontology";
import type { InvoiceChange, Workspace } from "./api.js";
import {
  attachmentPrefix, check, FileRow, readEvidence, RecordRow, removedRecordPrefix, workspace,
  type Account, type EM,
} from "./db.js";
import { direct } from "./workTables.js";

const target = { id: z.string().min(1).max(100), revision: z.int().positive() };
const changeSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...target, type: z.literal("delete") }),
  z.strictObject({
    ...target, type: z.literal("update"),
    command: z.discriminatedUnion("type", [
      z.strictObject({ type: z.literal("issue"), data: Sale }),
      z.strictObject({ type: z.literal("receive"), data: Purchase }),
    ]),
  }),
]);

type OrdinaryInvoice = Invoice | ReceivedInvoice;

function replacement(current: Workspace, before: OrdinaryInvoice, change: InvoiceChange) {
  if (change.type === "delete") return null;
  const { command } = change;
  check((command.type === "issue") === ("buyer" in before), 422, "invalid-request");
  const book = bookWithoutInvoice(current.book, before.id);
  const { series, postingPresets, postingDefaults, bankAccounts } = current.documents;
  const after = command.type === "issue"
    ? issue.run(book, command.data, postingPresets, postingDefaults, "buyer" in before ? before : undefined)
    : receive.run(book, command.data, postingPresets, "supplier" in before ? before : undefined);

  pinNumberSeries(book, series, command, after, before);
  const party = "buyer" in after ? after.buyer : after.supplier;
  pinDocumentLinks(party, command.type === "issue" ? "issued" : "received", after, current.contacts, bankAccounts ?? [], before);
  after.revision = Math.max(Date.now(), (before.revision ?? 0) + 1);
  return after;
}

// Existing payments must still settle the same receivable. Corrections also
// refer to the original document number, party and tax base.
function checkDependencies({ book }: Workspace, before: OrdinaryInvoice, after: OrdinaryInvoice | null) {
  if (book.receipts.some((receipt) => receipt.invoiceId === before.id)) {
    check(after && "buyer" in before && "buyer" in after && before.id === after.id &&
      isDeepStrictEqual(before.buyer, after.buyer) && before.issuedOn === after.issuedOn &&
      isDeepStrictEqual(before.entry, after.entry), 409, "invoice-with-payment");
  }
  if (book.supporting?.some((d) => d.kind === "correction" && d.originalId === before.id)) {
    check(after && before.id === after.id && before.issuedOn === after.issuedOn && before.suppliedOn === after.suppliedOn &&
      isDeepStrictEqual(before.tax, after.tax) && ("buyer" in before && "buyer" in after
        ? isDeepStrictEqual(before.buyer, after.buyer)
        : "supplier" in before && "supplier" in after && before.document === after.document &&
          isDeepStrictEqual(before.supplier, after.supplier)), 409, "invoice-with-correction");
  }
}

export function changeInvoice(em: EM, account: Account, subject: string, input: unknown) {
  const change = parseContract(changeSchema, input);
  return em.transactional(async (tx) => {
    const current = await workspace(tx, account, subject, true);
    const before = current.book.invoices.find((i) => i.id === change.id)
      ?? current.book.purchases?.find((i) => i.id === change.id);
    check(before && before.revision === change.revision, 409, "stale-invoice");
    const row = await tx.findOneOrFail(RecordRow, { subject, source: before.id });
    const after = replacement(current, before, change);
    checkDependencies(current, before, after);

    // Keep the original creation request for retry detection. The work log
    // stores both snapshots and who made this change.
    direct(tx, account, subject, after ? "invoice-update" : "invoice-delete", before.id,
      { record: before }, after && { record: after });
    if (after) row.result = after;
    row.source = after?.id ?? removedRecordPrefix + row.seq;
    if (row.source !== before.id) {
      // Attachments follow a renumbered invoice. A newly issued invoice that
      // reuses a deleted number must never pick up the old files.
      const files = await tx.find(FileRow, { subject, source: attachmentPrefix + before.id }, { fields: ["id", "source"] });
      for (const file of files) file.source = attachmentPrefix + row.source;
    }
    await tx.flush();
    const updated = await workspace(tx, account, subject);
    // Replaying the existing links in this transaction prevents orphaned
    // evidence and inconsistencies with an invoiced supply.
    try {
      await readEvidence(tx, subject, updated.book);
    } catch (error) {
      if (error instanceof ContractError) check(false, 409, "invoice-with-evidence");
      throw error;
    }
    return updated;
  });
}
