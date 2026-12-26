import { z } from "zod";
import type { Constraint } from "../legislation.js";
import { profile } from "../parameters.js";
import { provisions } from "../legislation.js";

const section = provisions("2009-280", "Daňový řád", { validFrom: "2009-09-03", effectiveFrom: "2011-01-01" });

export const procedure = {
  taxId: section(
    "130(1)",
    "Daňové identifikační číslo",
    "Předpona CZ v českém DIČ",
    "partial",
    "0.2.0",
    "Podporujeme 8 až 10 číslic za předponou. Přidělení DIČ neověřujeme.",
  ),
  time: section("33", "Počítání času", "Počítání a použití lhůt"),
  returnFiling: section("135", null, "Řádná daňová tvrzení"),
  amendedReturn: section("141", "Dodatečné daňové přiznání a dodatečné vyúčtování", "Dodatečná daňová tvrzení"),
} as const;

const prefix = {
  id: "cz.dic.prefix",
  kind: "law",
  code: "invalid-dic-prefix",
  source: procedure.taxId,
  test: { kind: "prefix", value: "CZ" },
} as const satisfies Constraint;
const stem = {
  id: "cz.dic.numeric-stem",
  kind: "profile",
  code: "unsupported-dic",
  profile: profile.id,
  test: { kind: "pattern", pattern: "^..[0-9]{8,10}$" },
} as const satisfies Constraint;

const startsWithCz = z.startsWith(prefix.test.value, prefix.code);
const normalized = z.string({ error: stem.code }).trim().toUpperCase();

export const Dic = normalized
  .regex(new RegExp(stem.test.pattern), stem.code)
  .check(startsWithCz)
  .meta({
    title: "DIČ",
    "x-ontology": {
      id: "cz.dic",
      kind: "entity",
      definition: "Daňové identifikační číslo",
      sources: [prefix.source],
      constraints: [prefix, stem],
    },
  });

export const taxIdentification = {
  id: prefix.id,
  sources: [prefix.source],
  schema: normalized.check(startsWithCz),
} as const;
