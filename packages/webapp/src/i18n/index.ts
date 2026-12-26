import type { Diagnostic, DiagnosticCode, OntologyMeta } from "@open-accounting/ontology";
import { cs } from "./cs.js";
import { definitions, en } from "./en.js";

type Locale = "cs" | "en";

export function formatDiagnostic(issue: Pick<Diagnostic, "code"> | DiagnosticCode, locale: Locale = "cs") {
  return (locale === "cs" ? cs : en)[typeof issue === "string" ? issue : issue.code];
}

export function formatDefinition({ id, definition }: OntologyMeta, locale: Locale = "cs") {
  return locale === "en" && Object.hasOwn(definitions, id) ? definitions[id] : definition;
}
