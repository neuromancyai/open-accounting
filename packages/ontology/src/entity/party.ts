import { z } from "zod";
import { Dic, Ico, requiredText } from "./primitive.js";

export const Party = z.object({
  contactId: z.uuid().optional(),
  ico: Ico.optional(),
  name: requiredText(),
  seat: requiredText(),
  // Store the empty string for a missing DIČ in existing book snapshots.
  dic: z.union([z.literal(""), Dic], { error: "unsupported-dic" }),
});
export type Party = z.infer<typeof Party>;

export const ContactInput = Party.omit({ contactId: true }).extend({
  role: z.enum(["customer", "supplier", "both"]),
  email: z.union([z.literal(""), z.email({ error: "invalid-contact-email" }).max(254)]).optional(),
});
export type ContactInput = z.infer<typeof ContactInput>;
export const Contact = ContactInput.extend({ id: z.uuid() });
export type Contact = z.infer<typeof Contact>;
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

// A stored string is the wording on pre-existing books and document snapshots.
export const BusinessIdentity = Party.extend({
  ico: Ico,
  registry: z.union([Registration, requiredText()]).optional(),
});
