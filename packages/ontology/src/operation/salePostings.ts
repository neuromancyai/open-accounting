import { requireFact } from "../diagnostics.js";
import type { Invoice } from "../entity/invoice.js";
import type { Line } from "../entity/journal.js";
import { czk, minor } from "../entity/money.js";
import {
  defaultAccounts, defaultVatAccounts, resolvePostingPreset, vatPostingPair,
  type InvoicePostingAccounts, type PostingPreset, type PostingPresetRef,
} from "../entity/postingPreset.js";

// Each company supplies only its active revisions for new sales. Verification can
// supply historical revisions as well. A changed selection must never silently rebind.
export function salePostings(
  items: Invoice["items"], difference: bigint, header: PostingPresetRef | undefined, presets: readonly PostingPreset[],
  accounts?: InvoicePostingAccounts, historical = false,
) {
  const inherited = header && resolvePostingPreset(presets, header, "issued");
  // Validate every explicit reference even when another line keeps the whole invoice pending.
  const selections = items.map(({ postingPreset }) =>
    postingPreset ? resolvePostingPreset(presets, postingPreset, "issued") : inherited,
  );
  const used: InvoicePostingAccounts = {};
  const vatAccounts = { standard: accounts?.standard ?? defaultVatAccounts.standard, reduced: accounts?.reduced ?? defaultVatAccounts.reduced };
  const lines: Line[] = [];
  for (const [itemIndex, { kind, tax }] of items.entries()) {
    const preset = selections[itemIndex];
    // Only invoices predating presets used the item kind to determine the account.
    const base = preset?.base ?? (historical && kind
      ? { debit: defaultAccounts.receivable, credit: defaultAccounts[kind] }
      : undefined);
    if (!base) return;
    const rate = tax.rate === 12 ? "reduced" : "standard";
    const vat = preset?.vat?.[rate] ?? vatPostingPair(base, "issued", rate, vatAccounts);
    const hasVat = minor(tax.vat) > 0n;
    if (hasVat && !preset?.vat?.[rate]) used[rate] = vat.credit;
    const split = hasVat && base.debit !== vat.debit;
    lines.push(
      { itemIndex, accountId: "receivable", accountCode: base.debit, side: "debit", amount: split ? tax.net : tax.gross },
      { itemIndex, accountId: kind ?? "revenue", accountCode: base.credit, side: "credit", amount: tax.net },
    );
    if (split)
      lines.push({ itemIndex, accountId: "receivable", accountCode: vat.debit, side: "debit", amount: tax.vat });
    if (hasVat)
      lines.push({ itemIndex, accountId: "outputVat", accountCode: vat.credit, side: "credit", amount: tax.vat });
  }
  // Rounding is part of the invoice as a whole, not a particular taxable item.
  if (difference > 0n) {
    const amount = czk(difference);
    used.roundingGain = accounts?.roundingGain ?? defaultAccounts.roundingGain;
    lines.push(
      { accountId: "receivable", accountCode: lines[0].accountCode, side: "debit", amount },
      { accountId: "roundingGain", accountCode: used.roundingGain, side: "credit", amount },
    );
  } else if (difference < 0n) {
    const credits = creditReceivables(lines, -difference);
    used.roundingLoss = accounts?.roundingLoss ?? defaultAccounts.roundingLoss;
    lines.push({ accountId: "roundingLoss", accountCode: used.roundingLoss, side: "debit", amount: czk(-difference) }, ...credits);
  }
  return { lines, postingAccounts: accounts && Object.keys(used).length ? used : undefined };
}

/** Apply payments and rounding to open receivables in order of first appearance on the invoice. */
export function creditReceivables(lines: readonly Line[], amount: bigint): Line[] {
  const balances = new Map<string, bigint>();
  for (const line of lines) {
    if (line.accountId !== "receivable") continue;
    const code = line.accountCode ?? defaultAccounts.receivable;
    const delta = minor(line.amount) * (line.side === "debit" ? 1n : -1n);
    balances.set(code, (balances.get(code) ?? 0n) + delta);
  }
  const credits: Line[] = [];
  for (const [accountCode, balance] of balances) {
    if (!amount) break;
    if (balance <= 0n) continue;
    const used = balance < amount ? balance : amount;
    credits.push({ accountId: "receivable", accountCode, side: "credit", amount: czk(used) });
    amount -= used;
  }
  requireFact(amount === 0n, "out-of-balance");
  return credits;
}
