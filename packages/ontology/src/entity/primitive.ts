import { z } from "zod";
import type { Constraint } from "../legislation.js";
import { civil } from "../statutes/2012-89.js";
import { limits, profile } from "../parameters.js";

export const Direction = z.enum(["issued", "received"]);
export type Direction = z.infer<typeof Direction>;

export const requiredText = (max: number = limits.text) =>
  z.string({ error: "required-text" }).trim().min(1, "required-text").max(max, "text-too-long");
const icoFormat = {
  id: "cz.ico.format",
  kind: "profile",
  profile: profile.id,
  code: "invalid-ico",
  test: { kind: "pattern", pattern: "^[0-9]{8}$" },
} as const satisfies Constraint;
export const Ico = z
  .string({ error: icoFormat.code })
  .min(1, { error: "required-text", abort: true })
  .regex(new RegExp(icoFormat.test.pattern), icoFormat.code)
  .meta({
    title: "IČO",
    "x-ontology": {
      id: "cz.ico",
      kind: "entity",
      definition: "Identifikační číslo osoby",
      sources: [civil.business],
      constraints: [icoFormat],
    },
  });
export { Dic } from "../statutes/2009-280.js";
export const DateOnly = z.iso.date({ error: "invalid-date" });
// The legal research snapshot is independent of the dates recorded in a book.
// Retain the public schema name used by document and journal contracts.
export const ProfileDay = DateOnly;
export const Amount = z.string({ error: "invalid-czk" }).regex(/^\d{1,15}(?:[.]\d{1,2})?$/, "invalid-czk");
