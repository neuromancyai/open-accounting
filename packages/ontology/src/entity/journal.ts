import { z } from "zod";
import { Amount, ProfileDay } from "./primitive.js";
import { PostingAccount } from "./postingPreset.js";
export const chart = {
  bank: "221",
  receivable: "311",
  outputVat: "343",
  service: "602",
  goods: "604",
  roundingGain: "648",
  roundingLoss: "548",
} as const;

export type Account = keyof typeof chart | "revenue";
const Side = z.enum(["debit", "credit"], { error: "invalid-side" });
export const PostingLine = z
  .object({
    accountId: z.string(),
    side: Side,
    amountInMinorUnits: z.bigint(),
  })
  .readonly();
export type PostingLine = z.infer<typeof PostingLine>;
export const JournalEntry = z
  .object({
    accountingCurrency: z.string(),
    postings: z.array(PostingLine).readonly(),
  })
  .readonly();
export type JournalEntry = z.infer<typeof JournalEntry>;
export const Line = z.object({
  accountId: z.enum(["revenue", ...Object.keys(chart) as (keyof typeof chart)[]], { error: "unknown-account" }),
  // Historical entries have only the account role. New postings pin the actual code.
  accountCode: PostingAccount.optional(),
  itemIndex: z.int().nonnegative().optional(),
  side: Side,
  amount: Amount,
}).refine((line) => line.accountId !== "revenue" || !!line.accountCode, {
  path: ["accountCode"], error: "invalid-posting-account",
});
export type Line = z.infer<typeof Line>;
export const Entry = z.object({
  id: z.string(),
  postedFrom: z.string(),
  date: ProfileDay,
  period: z.string(),
  currency: z.literal("CZK"),
  lines: z.array(Line),
});
export type Entry = z.infer<typeof Entry>;
