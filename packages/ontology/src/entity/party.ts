import { z } from "zod";
import { DateOnly, Dic, Ico, requiredText } from "./primitive.js";
import { BankAccounts, bankAccountKey, type RegisteredBankAccount } from "./bankAccount.js";

export const Party = z.object({
  contactId: z.uuid().optional(),
  contactRevision: z.int().positive().optional(),
  ico: Ico.optional(),
  name: requiredText(),
  seat: requiredText(),
  // Store the empty string for a missing DIČ in existing book snapshots.
  dic: z.union([z.literal(""), Dic], { error: "unsupported-dic" }),
});
export type Party = z.infer<typeof Party>;

export const Registration = z.discriminatedUnion(
  "type",
  [
    z.object({ type: z.literal("trade") }),
    z.object({
      type: z.literal("commercial"),
      court: requiredText(),
      section: requiredText(16),
      entry: z
        .string()
        .regex(/^[0-9]+$/, "invalid-registration")
        .max(24, "invalid-registration"),
    }),
    z.object({ type: z.literal("other"), description: requiredText() }),
  ],
  { error: "invalid-registration" },
);
export type Registration = z.infer<typeof Registration>;

export const VatRegistryResult = z.object({
  dic: Dic,
  type: z.enum(["payer", "identified-person", "vat-group", "unreliable-person", "not-found"]),
  unreliable: z.boolean().optional(),
  unreliableSince: DateOnly.optional(),
  generatedOn: DateOnly,
  accounts: z.array(z.object({ number: requiredText(64), publishedOn: DateOnly })),
});
export type VatRegistryResult = z.infer<typeof VatRegistryResult>;

// A public account may be listed both as a domestic number and as an IBAN.
export function publishedBankAccounts(vat: VatRegistryResult | undefined, newId: () => string): RegisteredBankAccount[] {
  const accounts = new Map<string, RegisteredBankAccount>();
  for (const { number } of vat?.accounts ?? []) {
    const key = bankAccountKey(number);
    if (key && !accounts.has(key)) accounts.set(key, { id: newId(), number });
    if (accounts.size === 100) break;
  }
  return [...accounts.values()];
}

const DataBoxes = z.array(z.string().regex(/^[a-z0-9]{7}$/i, "invalid-data-box")).max(100);
const AresRecord = z.object({
  ico: Ico,
  name: z.string(),
  seat: z.string(),
  dic: z.string().optional(),
  kind: z.enum(["company", "osvc", "unsupported"]),
  inactive: z.boolean().optional(),
  registry: Registration.optional(),
  legalForm: z.string().optional(),
  vatGroupDic: z.string().optional(),
  foundedOn: DateOnly.optional(),
  endedOn: DateOnly.optional(),
  updatedOn: DateOnly.optional(),
  dataBoxes: DataBoxes.optional(),
  email: z.string().optional(),
  deliveryAddress: z.string().optional(),
  address: z.object({
    street: z.string().optional(),
    houseNumber: z.string().optional(),
    city: z.string().optional(),
    postalCode: z.string().optional(),
    country: z.string().optional(),
    addressId: z.number().optional(),
  }).optional(),
  taxOffice: z.string().optional(),
  activities: z.array(z.string()).optional(),
});
export const ContactRegistry = z.object({
  checkedAt: z.int().positive(),
  ares: AresRecord.optional(),
  vat: VatRegistryResult.optional(),
});
export type ContactRegistry = z.infer<typeof ContactRegistry>;

// Each ID identifies one frozen set of public data. A workspace owns the contact, not this record.
export const EconomicSubject = z.object({
  id: z.uuid(),
  registry: ContactRegistry.extend({ ares: AresRecord }),
});
export type EconomicSubject = z.infer<typeof EconomicSubject>;

const ContactEmail = z.union([z.literal(""), z.email({ error: "invalid-contact-email" }).max(254)]);
export const ContactPerson = z.object({
  id: z.uuid(),
  name: requiredText(160),
  email: ContactEmail.optional(),
  phone: z.string().trim().max(50, "text-too-long").optional(),
});
export type ContactPerson = z.infer<typeof ContactPerson>;

export const ContactInput = Party.omit({ contactId: true, contactRevision: true }).extend({
  economicSubjectId: z.uuid().optional(),
  people: z.array(ContactPerson).max(100).refine((people) => new Set(people.map((p) => p.id)).size === people.length, "invalid-request").optional(),
  bankAccounts: BankAccounts.optional(),
  email: ContactEmail.optional(),
  dataBoxes: DataBoxes.optional(),
  vatPayer: z.boolean().optional(),
  vatUnreliable: z.boolean().optional(),
  registry: ContactRegistry.optional(),
});
export type ContactInput = z.infer<typeof ContactInput>;
export const Contact = ContactInput.extend({ id: z.uuid(), revision: z.int().positive().optional() });
export type Contact = z.infer<typeof Contact>;

export function registeredContact({ id, registry }: EconomicSubject): ContactInput {
  const { ico, name, seat, dic, email, dataBoxes } = registry.ares;
  return ContactInput.parse({
    economicSubjectId: id, registry, ico, name, seat, dic: dic ?? "", email, dataBoxes: dataBoxes?.slice(0, 1),
  });
}

// Older workspace contacts may have explicit VAT flags.
export function contactVat(contact: Pick<ContactInput, "vatPayer" | "vatUnreliable" | "registry">) {
  const vat = contact.registry?.vat;
  const known = vat && vat.type !== "not-found";
  return {
    vatPayer: contact.vatPayer ?? (known ? vat.type === "payer" || vat.type === "vat-group" : undefined),
    vatUnreliable: contact.vatUnreliable ?? (known && vat.type === "unreliable-person" ? true : vat?.unreliable),
  };
}

// A stored string is the wording on pre-existing books and document snapshots.
export const BusinessIdentity = Party.extend({
  ico: Ico,
  registry: z.union([Registration, requiredText()]).optional(),
});
