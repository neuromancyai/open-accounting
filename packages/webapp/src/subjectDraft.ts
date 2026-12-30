import type { RegistryResults, RegistrySuggestion } from "@open-accounting/cloud";
import { Ico, Dic, type Company, type SubjectKind } from "@open-accounting/ontology";

export type Draft = {
  fields: Company;
  auto?: Partial<Pick<RegistrySuggestion, "ico" | "dic" | "name" | "seat">>;
  match?: RegistrySuggestion;
  suggestions?: RegistryResults;
  nameSearch?: { term: string; matches: RegistrySuggestion[] };
  notice?: { field: SearchField | "seat"; message: string };
};
export type Subjects = { kind: SubjectKind } & Record<SubjectKind, Draft>;
export type SearchField = "name" | "ico" | "dic";
const empty = { name: "", ico: "", dic: "", seat: "" };

export function initialSubjects(name: string): Subjects {
  return {
    kind: "osvc",
    osvc: { fields: { ...empty, kind: "osvc", name } },
    company: { fields: { ...empty, kind: "company" } },
  };
}

export function searchName(name: string) {
  const term = name.trim().replace(/\s+/gu, " ");
  return term.length >= 3 && term.length <= 160 && /\p{L}/u.test(term) ? term : "";
}

// The ARES search API has no DIČ filter. Verify the returned DIČ locally.
// https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/v3/api-docs
export type SearchTarget = { name: string } | { ico: string };
export function searchTarget({ name, ico, dic }: Company, field: SearchField): SearchTarget | undefined {
  if (field === "ico") return Ico.safeParse(ico).success ? { ico } : undefined;
  if (field === "dic") {
    const parsed = Dic.safeParse(dic);
    if (!parsed.success) return;
    const stem = parsed.data.slice(2);
    if (Ico.safeParse(stem).success) return { ico: stem };
    if (Ico.safeParse(ico).success) return { ico };
  }
  const term = searchName(name);
  if (term) return { name: term };
}

const words = (value: string) =>
  value
    .toLocaleLowerCase("cs")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

// ARES may return nothing for an unfinished word. Narrow the last page(s)
// locally while typing, without treating a prefix as an exact registry match.
function prefixMatches(name: string, recent: RegistrySuggestion[]): RegistryResults | undefined {
  const terms = words(searchName(name));
  if (!terms.length) return;
  const matches = recent.filter((item) => {
    const tokens = words(item.name);
    return terms.every((part) => tokens.some((token) => token.startsWith(part)));
  });
  if (matches.length) return { matches, total: matches.length, next: null };
}

export function editIdentity({ fields, auto, nameSearch, match }: Draft, field: SearchField, value: string): Draft {
  const updated = { ...fields, [field]: value };
  // Drop the previous subject's autofill, keeping user input and manual corrections.
  // Removing the optional DIČ alone does not mean the user changed subjects.
  if (auto && field !== "dic") {
    for (const key of ["name", "ico", "dic", "seat"] as const) {
      if (key !== field && fields[key] === auto[key]) updated[key] = "";
    }
  }
  if (field === "name" && nameSearch && value.trim()) {
    return { fields: updated, nameSearch, suggestions: prefixMatches(value, nameSearch.matches) };
  }
  return { fields: updated, auto: field === "dic" ? auto : undefined, match: field === "dic" ? match : undefined };
}

export function fillMatch(draft: Draft, match: RegistrySuggestion, searched?: SearchField): Draft {
  const { fields } = draft;
  const auto: Partial<Pick<RegistrySuggestion, "ico" | "dic" | "name" | "seat">> = {
    name: match.name,
    ico: match.ico,
    seat: match.seat,
    dic: match.dic?.toUpperCase() ?? "",
  };
  if (searched) {
    // Canonicalize an exact name match while retaining the typed lookup key.
    if (searched !== "name") delete auto[searched];
    for (const key of ["ico", "dic", "seat"] as const) {
      if (fields[key] && fields[key] !== draft.auto?.[key]) delete auto[key];
    }
  }
  // Keep the original choices available when reopening a manual selection.
  const choices = searched ? {} : { suggestions: draft.suggestions, nameSearch: draft.nameSearch };
  return { fields: { ...fields, ...auto }, match, auto, ...choices };
}

export function suggest(draft: Draft, field: SearchField, results: RegistryResults, start = 0): Draft {
  const { fields } = draft;
  if (start && draft.nameSearch) {
    const matches = new Map(draft.nameSearch.matches.map((item) => [item.ico, item]));
    for (const item of results.matches) matches.set(item.ico, item);
    const suggestions = { ...results, matches: [...matches.values()] };
    const nameSearch = { ...draft.nameSearch, matches: suggestions.matches };
    return { ...draft, suggestions, nameSearch, notice: undefined };
  }
  const options =
    field === "dic" ? results.matches.filter((m) => m.dic?.toUpperCase() === fields.dic) : results.matches;
  if (!options.length) {
    if (field === "name" && draft.suggestions) return draft;
    const message = field === "dic" ? "DIČ nenalezeno v ARES" : "Žádná shoda v ARES";
    return { ...draft, notice: { field, message } };
  }
  const candidate = options[0];
  const unique = field === "dic" ? options.length === 1 : results.total === 1;
  const exact =
    field !== "name" ||
    searchName(candidate.name).toLocaleLowerCase("cs") === searchName(fields.name).toLocaleLowerCase("cs");
  const compatible =
    (!fields.ico || fields.ico === candidate.ico) && (!fields.dic || fields.dic === candidate.dic?.toUpperCase());
  if (unique && exact && (compatible || field === "ico")) return fillMatch(draft, candidate, field);
  const suggestions = field === "dic" ? { matches: options, total: options.length, next: null } : results;
  const nameSearch = field === "name" ? { term: searchName(fields.name), matches: options } : undefined;
  return { ...draft, suggestions, nameSearch };
}
