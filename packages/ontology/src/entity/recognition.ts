import { z } from "zod";
import { law } from "../statutes/index.js";
import { EvidenceKind, Observation } from "./evidence.js";

export const RecognitionClassification = Observation.pick({ kind: true }).meta({
  title: "Rozpoznaný druh podkladu",
  "x-ontology": {
    id: "cz.evidence.classification",
    kind: "entity",
    definition: "První odhad druhu podkladu včetně nerozpoznaného nebo jiného dokumentu.",
    sources: [law.evidenceBasis],
  },
});
export type RecognitionClassification = z.infer<typeof RecognitionClassification>;

// Neither a guess of "other" nor an unknown document warrants extraction.
export const RecognitionKind = EvidenceKind.exclude(["unknown", "other"]);
export const RecognitionData = Observation.extend({
  kind: RecognitionKind,
}).meta({
  title: "Rozpoznané údaje podkladu",
  "x-ontology": {
    id: "cz.evidence.recognition",
    kind: "entity",
    definition: "Strojový přepis podkladu před ověřením údajů a vazeb.",
    sources: [law.evidenceBasis, law.document, law.authenticity, law.acceptance],
  },
});
export type RecognitionData = z.infer<typeof RecognitionData>;

// Older transcriptions sometimes put country-prefixed VAT IDs into IČO fields.
// This only separates observations. Never infer a registration number from a VAT ID.
export function recognitionObservation(data: RecognitionData): Observation {
  const result: Observation = { ...data };
  if (data.lines) result.lines = data.lines.map((line) => ({ ...line }));
  for (const role of ["seller", "buyer", "issuer", "recipient"] as const) {
    const id = data[role];
    if (!id || !/^[a-z]{2,4}\d{6,12}[a-z\d]{0,4}$/i.test(id.replace(/[\s.-]/g, ""))) continue;
    const vatId = `${role}VatId` as const;
    if (!result[vatId]) result[vatId] = id;
    delete result[role];
  }
  return result;
}
