import { z } from "zod";
import { Direction, requiredText } from "./primitive.js";
import { requireFact } from "../diagnostics.js";

// Initial chart and compatibility values for entries predating company defaults.
export const defaultVatAccounts = { standard: "343021", reduced: "343012" } as const;
export const defaultAccounts = {
  receivable: "311000", service: "602000", goods: "604000", bank: "221001",
  roundingGain: "648000", roundingLoss: "548000",
} as const;

export const PostingAccount = z.string().trim().regex(/^\d{3,6}$/, "invalid-posting-account");
export const PostingPair = z.strictObject({
  debit: PostingAccount,
  credit: PostingAccount,
}).refine((p) => p.debit !== p.credit, { path: ["credit"], error: "same-posting-account" });
export type PostingPair = z.infer<typeof PostingPair>;

export const PostingDefaults = z.strictObject({
  revision: z.int().positive(),
  standard: PostingAccount,
  reduced: PostingAccount,
  roundingGain: PostingAccount,
  roundingLoss: PostingAccount,
  bank: PostingAccount,
  bankAccounts: z.record(z.uuid(), PostingAccount),
});
export type PostingDefaults = z.infer<typeof PostingDefaults>;

// Only the defaults actually used on a document need to survive later settings changes.
export const InvoicePostingAccounts = PostingDefaults.pick({
  standard: true, reduced: true, roundingGain: true, roundingLoss: true,
}).partial();
export type InvoicePostingAccounts = z.infer<typeof InvoicePostingAccounts>;

export function vatPostingPair(
  base: PostingPair, direction: Direction, rate: keyof typeof defaultVatAccounts,
  accounts: Pick<PostingDefaults, "standard" | "reduced"> = defaultVatAccounts,
): PostingPair {
  return direction === "issued"
    ? { debit: base.debit, credit: accounts[rate] }
    : { debit: accounts[rate], credit: base.credit };
}

export const PostingPresetRef = z.strictObject({ id: z.uuid(), revision: z.int().positive() });
export type PostingPresetRef = z.infer<typeof PostingPresetRef>;

export const PostingPresetInput = z.strictObject({
  name: requiredText(100),
  // Revisions recorded before purchase presets were always for sales.
  direction: Direction.default("issued"),
  base: PostingPair,
  vat: z.strictObject({ standard: PostingPair.optional(), reduced: PostingPair.optional() }).optional(),
});
export type PostingPresetInput = z.infer<typeof PostingPresetInput>;
export const PostingPreset = PostingPresetInput.safeExtend(PostingPresetRef.shape);
export type PostingPreset = z.infer<typeof PostingPreset>;

export function resolvePostingPreset(presets: readonly PostingPreset[], ref: PostingPresetRef, direction: Direction) {
  const preset = presets.find((p) => p.id === ref.id && p.revision === ref.revision && p.direction === direction);
  requireFact(preset, "posting-preset-changed", "postingPreset");
  return preset;
}

function preset(id: string, direction: Direction, name: string, debit: string, credit: string): PostingPreset {
  return { id, revision: 1, direction, name, base: { debit, credit } };
}

export function defaultPostingPresets(): PostingPreset[] {
  return [
    preset("c35ff59a-4b79-4cbc-a248-f7aa175ce601", "issued", "Prodej služeb", defaultAccounts.receivable, defaultAccounts.service),
    preset("c35ff59a-4b79-4cbc-a248-f7aa175ce602", "issued", "Prodej zboží", defaultAccounts.receivable, defaultAccounts.goods),
    ...additionalPostingPresets(),
  ];
}

export function defaultPostingDefaults(): PostingDefaults {
  return {
    revision: 1,
    ...defaultVatAccounts,
    roundingGain: defaultAccounts.roundingGain,
    roundingLoss: defaultAccounts.roundingLoss,
    bank: defaultAccounts.bank,
    bankAccounts: {},
  };
}

// Only these five are added to companies that already had editable sales presets.
export function additionalPostingPresets(): PostingPreset[] {
  return [
    preset("c35ff59a-4b79-4cbc-a248-f7aa175ce603", "issued", "Tržby za vlastní výrobky", defaultAccounts.receivable, "601000"),
    preset("c35ff59a-4b79-4cbc-a248-f7aa175ce604", "received", "Nákup zboží", "504000", "321000"),
    preset("c35ff59a-4b79-4cbc-a248-f7aa175ce605", "received", "Nakoupené ostatní služby", "518000", "321000"),
    preset("c35ff59a-4b79-4cbc-a248-f7aa175ce606", "received", "Opravy a udržování", "511000", "321000"),
    preset("c35ff59a-4b79-4cbc-a248-f7aa175ce607", "received", "Spotřeba energie", "502000", "321000"),
  ];
}
