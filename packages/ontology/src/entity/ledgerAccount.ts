import { z } from "zod";
import { requiredText } from "./primitive.js";
import type { RegisteredBankAccount } from "./bankAccount.js";
import {
  defaultAccounts, defaultVatAccounts, PostingAccount, PostingDefaults, PostingPresetInput, type PostingPreset,
} from "./postingPreset.js";

export const LedgerAccountType = z.enum([
  "asset", "liability", "balance", "expense", "revenue", "closing", "offBalance", "internal", "other",
], { error: "invalid-ledger-account-type" });
export type LedgerAccountType = z.infer<typeof LedgerAccountType>;
export const ledgerAccountTypeLabels: Record<LedgerAccountType, string> = {
  asset: "Aktivní",
  liability: "Pasivní",
  balance: "Aktivní i pasivní",
  expense: "Nákladový",
  revenue: "Výnosový",
  closing: "Závěrkový",
  offBalance: "Podrozvahový",
  internal: "Vnitropodnikový",
  other: "Ostatní",
};

// The code is the stable key within a company. Journal lines already store it as a string.
export const LedgerAccountInput = z.strictObject({
  code: PostingAccount,
  name: requiredText(100),
  type: LedgerAccountType,
});
export type LedgerAccountInput = z.infer<typeof LedgerAccountInput>;
export const LedgerAccount = LedgerAccountInput.extend({
  revision: z.int().positive(),
});
export type LedgerAccount = z.infer<typeof LedgerAccount>;

const starterAccounts: [string, string, LedgerAccountType][] = [
  ["022000", "Samostatné movité věci a soubory movitých věcí", "asset"],
  ["112000", "Materiál na skladě", "asset"],
  ["132000", "Zboží na skladě a v prodejnách", "asset"],
  ["211000", "Pokladna", "asset"],
  ["221000", "Bankovní účty", "asset"],
  [defaultAccounts.bank, "Bankovní účet 1", "asset"],
  ["261000", "Peníze na cestě", "balance"],
  [defaultAccounts.receivable, "Odběratelé", "asset"],
  ["314000", "Poskytnuté provozní zálohy", "asset"],
  ["315000", "Ostatní pohledávky", "asset"],
  ["321000", "Dodavatelé", "liability"],
  ["324000", "Přijaté provozní zálohy", "liability"],
  ["325000", "Ostatní závazky", "liability"],
  ["331000", "Zaměstnanci", "liability"],
  ["336000", "Zúčtování s institucemi sociálního zabezpečení a zdravotního pojištění", "balance"],
  ["341000", "Daň z příjmů", "balance"],
  ["343000", "Daň z přidané hodnoty", "balance"],
  [defaultVatAccounts.reduced, "DPH – snížená sazba 12 %", "balance"],
  [defaultVatAccounts.standard, "DPH – základní sazba 21 %", "balance"],
  ["411000", "Základní kapitál", "liability"],
  ["501000", "Spotřeba materiálu", "expense"],
  ["502000", "Spotřeba energie", "expense"],
  ["504000", "Prodané zboží", "expense"],
  ["511000", "Opravy a udržování", "expense"],
  ["512000", "Cestovné", "expense"],
  ["513000", "Náklady na reprezentaci", "expense"],
  ["518000", "Ostatní služby", "expense"],
  ["521000", "Mzdové náklady", "expense"],
  [defaultAccounts.roundingLoss, "Ostatní provozní náklady", "expense"],
  ["568000", "Ostatní finanční náklady", "expense"],
  ["601000", "Tržby za vlastní výrobky", "revenue"],
  [defaultAccounts.service, "Tržby z prodeje služeb", "revenue"],
  [defaultAccounts.goods, "Tržby za zboží", "revenue"],
  [defaultAccounts.roundingGain, "Ostatní provozní výnosy", "revenue"],
  ["662000", "Úroky", "revenue"],
];

function* accountReferences({ base, vat }: PostingPresetInput) {
  for (const side of ["debit", "credit"] as const) {
    yield { code: base[side], path: ["base", side] };
    for (const rate of ["standard", "reduced"] as const) {
      const pair = vat?.[rate];
      if (pair) yield { code: pair[side], path: ["vat", rate, side] };
    }
  }
}

const automaticFields = ["standard", "reduced", "roundingGain", "roundingLoss", "bank"] as const;

// A bare three-digit code and its zero-padded form both denote a synthetic account.
export function syntheticAccountCode(code: string) {
  return code.slice(0, 3);
}

function isAnalytical(code: string) {
  return /[1-9]/.test(code.slice(3));
}

export function ledgerAccountDeletionBlock(
  code: string, accounts: readonly LedgerAccount[], presets: readonly PostingPreset[], postedCodes: ReadonlySet<string>,
  defaults: PostingDefaults,
) {
  if (automaticFields.some((field) => defaults[field] === code) || Object.values(defaults.bankAccounts).includes(code))
    return "automatic";
  if (postedCodes.has(code)) return "journal";
  for (const preset of presets) {
    for (const ref of accountReferences(preset)) if (ref.code === code) return "preset";
  }
  if (!isAnalytical(code) && accounts.some((a) =>
    isAnalytical(a.code) && syntheticAccountCode(a.code) === syntheticAccountCode(code))) return "analytical";
}

function receivables(preset: PostingPresetInput) {
  if (preset.direction !== "issued") return [];
  const refs = [{ code: preset.base.debit, path: ["base", "debit"] }];
  for (const rate of ["standard", "reduced"] as const) {
    const pair = preset.vat?.[rate];
    if (pair) refs.push({ code: pair.debit, path: ["vat", rate, "debit"] });
  }
  return refs;
}

function vatConflict(preset: PostingPresetInput, rate: "standard" | "reduced", defaults: PostingDefaults) {
  return !preset.vat?.[rate] && defaults[rate] ===
    (preset.direction === "issued" ? preset.base.debit : preset.base.credit);
}

// Validate both directions of the relationship when changing presets or the company's defaults.
export function postingDefaultsSchema(
  accounts: readonly LedgerAccount[], presets: readonly PostingPreset[], banks: readonly RegisteredBankAccount[],
) {
  const active = new Set(accounts.map((a) => a.code));
  const claims = new Set(presets.flatMap(receivables).map((ref) => ref.code));
  return PostingDefaults.superRefine((defaults, ctx) => {
    function validate(code: string, path: string[], conflict: boolean) {
      if (!active.has(code)) ctx.addIssue({ code: "custom", path, message: "inactive-ledger-account" });
      else if (conflict) ctx.addIssue({ code: "custom", path, message: "posting-default-conflict" });
    }
    for (const field of automaticFields) {
      const conflict = field === "standard" || field === "reduced"
        ? presets.some((p) => vatConflict(p, field, defaults))
        : claims.has(defaults[field]);
      validate(defaults[field], [field], conflict);
    }
    for (const [id, code] of Object.entries(defaults.bankAccounts)) {
      const path = ["bankAccounts", id];
      if (!banks.some((b) => b.id === id)) ctx.addIssue({ code: "custom", path, message: "bank-account-mismatch" });
      validate(code, path, claims.has(code));
    }
  });
}

export function postingPresetInputForChart(accounts: readonly LedgerAccount[], defaults: PostingDefaults) {
  const active = new Set(accounts.map((a) => a.code));
  const clearing = new Set([defaults.bank, defaults.roundingGain, defaults.roundingLoss, ...Object.values(defaults.bankAccounts)]);
  return PostingPresetInput.superRefine((preset, ctx) => {
    for (const { code, path } of accountReferences(preset)) {
      if (!active.has(code)) ctx.addIssue({ code: "custom", path, message: "inactive-ledger-account" });
    }
    for (const { code, path } of receivables(preset)) {
      if (clearing.has(code)) ctx.addIssue({ code: "custom", path, message: "invalid-receivable-account" });
    }
    for (const rate of ["standard", "reduced"] as const) {
      if (vatConflict(preset, rate, defaults)) {
        const path = ["vat", rate, preset.direction === "issued" ? "credit" : "debit"];
        ctx.addIssue({ code: "custom", path, message: "same-posting-account" });
      }
    }
  });
}

export function defaultChartOfAccounts(presets: readonly PostingPreset[] = []): LedgerAccount[] {
  const chart = new Map<string, LedgerAccount>();
  for (const [code, name, type] of starterAccounts) chart.set(code, { code, name, type, revision: 1 });
  // Older presets accepted arbitrary codes. Preserve them without guessing their classification.
  for (const preset of presets) {
    for (const { code } of accountReferences(preset)) {
      if (!chart.has(code)) chart.set(code, { code, name: "Účet " + code, type: "other", revision: 1 });
    }
  }
  return [...chart.values()].sort((a, b) => a.code.localeCompare(b.code));
}
