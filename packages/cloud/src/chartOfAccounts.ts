import { z } from "zod";
import {
  ledgerAccountDeletionBlock, LedgerAccount, LedgerAccountInput, parseContract, postedLedgerAccountCodes,
} from "@open-accounting/ontology";
import type { LedgerAccountChange } from "./api.js";
import { activeRecords, check, companyDocuments, RecordRow, subjectAccess, type Account, type EM } from "./db.js";
import { direct } from "./workTables.js";

const { code, revision } = LedgerAccount.shape;
const changeSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("create"), data: LedgerAccountInput }),
  z.strictObject({ type: z.literal("update"), data: LedgerAccountInput, revision }),
  z.strictObject({ type: z.literal("delete"), code, revision }),
]);

export async function updateLedgerAccount(em: EM, account: Account, subject: string, input: unknown) {
  return em.transactional(async (tx) => {
    const { role, unit } = await subjectAccess(tx, account, subject, true);
    check(role === "owner", 403, "owner-required");
    const change: LedgerAccountChange = parseContract(changeSchema, input);
    const documents = companyDocuments(unit.identity.documents);
    const current = documents.chartOfAccounts;
    const code = "data" in change ? change.data.code : change.code;
    const before = current.find((entry) => entry.code === code);
    // Reusing an unused number must not let a stale edit affect the new account.
    const deleted = { ...documents.deletedLedgerAccountRevisions };
    let after: LedgerAccount | null;
    if (change.type === "create") {
      check(!before, 409, "duplicate-ledger-account");
      after = { ...change.data, revision: (deleted[code] ?? 0) + 1 };
      delete deleted[code];
    } else {
      check(before?.revision === change.revision, 409, "ledger-account-changed");
      if (change.type === "delete") {
        const rows = await tx.find(RecordRow, { subject, ...activeRecords }, { fields: ["result"] });
        const posted = postedLedgerAccountCodes(rows.flatMap(({ result }) => "entry" in result ? [result] : []));
        check(!ledgerAccountDeletionBlock(code, current, documents.postingPresets, posted, documents.postingDefaults),
          409, "ledger-account-in-use");
        deleted[code] = before.revision;
        after = null;
      } else {
        if (before.name === change.data.name && before.type === change.data.type) return current;
        after = { ...change.data, revision: before.revision + 1 };
      }
    }

    const chartOfAccounts = current.filter((entry) => entry.code !== code);
    if (after) chartOfAccounts.push(after);
    chartOfAccounts.sort((a, b) => a.code.localeCompare(b.code));
    direct(tx, account, subject, "ledger-account", code, before ?? null, after);
    unit.identity = { ...unit.identity, documents: { ...documents, chartOfAccounts, deletedLedgerAccountRevisions: deleted } };
    return chartOfAccounts;
  });
}
