import { z } from "zod";
import { requiredText } from "./primitive.js";

// Match the printed and electronic forms without changing the document snapshot.
// The Czech BBAN is bank code (4), prefix (6) and account number (10).
export function bankAccountKey(number: string): string {
  const text = number.replace(/\s/g, "").toUpperCase();
  const local = /^(?:(\d{1,6})-)?(\d{1,10})\/(\d{4})$/.exec(text);
  if (local) {
    const [, prefix = "", account, bank] = local;
    if (bank === "0000" || /^0+$/.test(account)) return "";
    return bank + prefix.padStart(6, "0") + account.padStart(10, "0");
  }
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(text)) return "";
  const bban = text.slice(4);
  const digits = (bban + text.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  if (BigInt(digits) % 97n !== 1n) return "";
  if (!text.startsWith("CZ")) return text;
  return /^\d{20}$/.test(bban) && !bban.startsWith("0000") && !bban.endsWith("0000000000") ? bban : "";
}

export const RegisteredBankAccount = z.strictObject({
  id: z.uuid(),
  number: requiredText(64).refine((value) => !!bankAccountKey(value), "invalid-bank-account"),
  label: z.string().trim().max(64, "text-too-long").optional(),
  // Omitted when unknown. Historical snapshots must remain readable as currency lists change.
  currencies: z.array(z.string().regex(/^[A-Z]{3}$/, "invalid-request"))
    .min(1, "invalid-request")
    .refine((codes) => new Set(codes).size === codes.length, "invalid-request")
    .optional(),
  isDefault: z.boolean().optional(),
});
export type RegisteredBankAccount = z.infer<typeof RegisteredBankAccount>;

export const BankAccounts = z.array(RegisteredBankAccount).max(100, "bank-account-limit").superRefine((accounts, ctx) => {
  const ids = new Set<string>();
  const numbers = new Set<string>();
  let hasDefault = false;
  accounts.forEach((account, index) => {
    if (account.isDefault) {
      if (hasDefault)
        ctx.addIssue({ code: "custom", path: [index, "isDefault"], message: "duplicate-default-account" });
      hasDefault = true;
    }
    const key = bankAccountKey(account.number);
    if (ids.has(account.id) || (key && numbers.has(key)))
      ctx.addIssue({ code: "custom", path: [index, "number"], message: "duplicate-bank-account" });
    ids.add(account.id);
    numbers.add(key);
  });
});
