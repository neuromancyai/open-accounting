import { z } from "zod";
export type Coverage = "scoped" | "partial" | "planned" | "inventory";
type IsoDate = `${number}-${number}-${number}`;
type Dates = { validFrom: IsoDate; effectiveFrom: IsoDate };
export type SoftwareVersion = `${number}.${number}.${number}`;

// These dates describe the original instrument. Its amendments can have their own
// commencement dates. The official link selects the accounting profile's snapshot.
export function instrument(id: string, title: string, { validFrom, effectiveFrom }: Dates) {
  const [year, number] = id.split("-");
  return {
    id,
    title,
    act: `${number}/${year} Sb.`,
    validFrom,
    effectiveFrom,
    official: `https://e-sbirka.gov.cz/sb/${year}/${number}/2026-01-01`,
    consolidated: `https://www.zakonyprolidi.cz/cs/${id}`,
    supportedSince: null as SoftwareVersion | null,
  };
}

// A first supported version is historical metadata. Package releases must never
// retroactively move it forward or assign support to a planned provision.
type Support = [] | [status: "partial" | "scoped", since: SoftwareVersion, gap: string];

export function provisions(...args: Parameters<typeof instrument>) {
  const source = instrument(...args);
  // A heading belongs to the individual paragraph. Parent part and chapter names
  // are excluded. Scope and gap describe software coverage in our own words.
  return (section: string, heading: string | null, scope: string, ...support: Support) => {
    const [status = "planned" as const, supportedSince = null, gap = ""] = support;
    const anchor = /^(\d+\w*)\((\d+)\)$/.test(section) ? section.replace(/\((\d+)\)$/, "-$1") : section.split("(")[0];
    return {
      ...source,
      heading,
      scope,
      status,
      supportedSince,
      gap,
      provision: `§ ${section}`,
      section: `${source.consolidated}#p${anchor}`,
    };
  };
}

export type Provision = ReturnType<ReturnType<typeof provisions>>;
export type ContractSource = { id: string; sources: readonly Provision[] };
/** A schema can be inspected without evaluating it. The catalog owns provision URLs. */
export const legislation = z.registry<ContractSource>();

export type Constraint = {
  id: string;
  code: import("./diagnostics.js").DiagnosticCode;
  test: { kind: "prefix"; value: string } | { kind: "pattern"; pattern: string };
} & ({ kind: "law"; source: Provision } | { kind: "profile"; profile: string });

export interface OntologyMeta {
  id: string;
  kind: "entity" | "contract";
  definition: string;
  sources: readonly Provision[];
  constraints?: readonly Constraint[];
}

declare module "zod" {
  interface GlobalMeta {
    "x-ontology"?: OntologyMeta;
  }
}
