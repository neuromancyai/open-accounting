import { z } from "zod";
import type { Constraint } from "../legislation.js";
import { civil } from "../statutes/2012-89.js";
import { limits, profile } from "../parameters.js";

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
export const ProfileDay = DateOnly.refine(
  (value) => value >= profile.from && value <= profile.through,
  "outside-profile",
);
export const Amount = z.string({ error: "invalid-czk" }).regex(/^\d{1,15}(?:[.]\d{1,2})?$/, "invalid-czk");
