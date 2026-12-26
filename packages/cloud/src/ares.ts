import { Ico, type Company, type Registration, type SubjectKind } from "@open-accounting/ontology";
import { check, HttpError } from "./db.js";
import type { RegistrySearch } from "./api.js";

export type RegistrySuggestion = Pick<Company, "name" | "ico" | "seat"> & {
  dic?: string;
  kind: SubjectKind | "unsupported";
  inactive?: boolean;
  registry?: Registration;
};
export type RegistryResults = { matches: RegistrySuggestion[]; total: number; next: number | null };
export type CompanyLookup = (ico: string) => Promise<RegistrySuggestion>;
export type CompanySearch = (filter: RegistrySearch) => Promise<RegistryResults>;

const base = "https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/";
const pageSize = 5;
type AresData = {
  ico?: unknown;
  obchodniJmeno?: unknown;
  sidlo?: { textovaAdresa?: unknown };
  dic?: unknown;
  pravniForma?: string;
  datumZaniku?: string;
  seznamRegistraci?: { stavZdrojeVr?: string; stavZdrojeRzp?: string };
  dalsiUdaje?: { datovyZdroj?: string; spisovaZnacka?: string }[];
};

// Supported Czech business forms from ČSÚ FORMA https://apl2.czso.cz/iSMS/cisdet.jsp?kodcis=56
function businessKind(form: string | undefined): RegistrySuggestion["kind"] {
  if (form && ["101", "105", "107"].includes(form)) return "osvc";
  if (form && ["111", "112", "113", "121"].includes(form)) return "company";
  return "unsupported";
}

// A company may also have an active trade licence. Never substitute it for
// a missing commercial register reference. ARES uses ODDIL VLOZKA/SOUD.
function registration(data: AresData, kind: RegistrySuggestion["kind"]): Registration | undefined {
  const sources = data.seznamRegistraci;
  if (sources?.stavZdrojeVr === "AKTIVNI") {
    const file =
      Array.isArray(data.dalsiUdaje) && data.dalsiUdaje.find((row) => row?.datovyZdroj === "vr")?.spisovaZnacka;
    const match = typeof file === "string" && /^([a-zA-Z]{1,16})\s+(\d{1,24})\/([A-Z0-9]+)$/.exec(file.trim());
    if (match) return { type: "commercial", court: match[3], section: match[1], entry: match[2] };
  }
  if (
    kind === "osvc" &&
    data.pravniForma === "101" &&
    sources?.stavZdrojeVr === "NEEXISTUJICI" &&
    sources.stavZdrojeRzp === "AKTIVNI"
  )
    return { type: "trade" };
}

function suggestion(record: unknown): RegistrySuggestion {
  const data = record as AresData;
  const ico = data?.ico;
  check(typeof ico === "string" && Ico.safeParse(ico).success, 502, "ares-incomplete");
  const kind = businessKind(data.pravniForma);
  const seat = data.sidlo?.textovaAdresa;
  return {
    ico,
    kind,
    name: typeof data.obchodniJmeno === "string" ? data.obchodniJmeno.trim() : "",
    seat: typeof seat === "string" ? seat.trim() : "",
    dic: typeof data.dic === "string" ? data.dic.trim().toUpperCase() : undefined,
    ...(data.datumZaniku && { inactive: true }),
    registry: registration(data, kind),
  };
}

/** https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/v3/api-docs
 * Share the request budget across identifier lookups and name searches.
 * Creation rechecks identity by IČO. A match confers no access rights.
 */
export function createAresClient(request: typeof fetch = fetch) {
  let remaining = 60,
    reset = Date.now() + 60_000,
    active = 0;
  async function send(path: string, body?: object) {
    if (Date.now() >= reset) {
      remaining = 60;
      reset = Date.now() + 60_000;
    }
    if (!remaining || active >= 3) throw new HttpError(429, "try-later");
    remaining--;
    active++;
    try {
      const response = await request(base + path, {
        signal: AbortSignal.timeout(6000),
        redirect: "error",
        headers: { accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
        ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
      });
      if (response.status === 404) throw new HttpError(404, "ares-not-found");
      if (response.status === 429) throw new HttpError(429, "try-later");
      if (response.status === 400 && body) throw new HttpError(400, "ares-refine");
      if (!response.ok) throw new HttpError(502, "ares-unavailable");
      return (await response.json()) as unknown;
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(502, "ares-unavailable");
    } finally {
      active--;
    }
  }
  const lookup: CompanyLookup = async (ico) => {
    check(Ico.safeParse(ico).success, 400, "invalid-ico");
    const result = suggestion(await send(ico));
    check(result.ico === ico, 502, "ares-incomplete");
    return result;
  };
  const search: CompanySearch = async ({ name, start }) => {
    const term = name.trim().replace(/\s+/gu, " ");
    check(term.length >= 3 && term.length <= 160 && /[\p{L}\p{N}]/u.test(term), 400, "ares-refine");
    check(Number.isSafeInteger(start) && start >= 0 && start <= 995, 400, "invalid-request");
    const result = (await send("vyhledat", { obchodniJmeno: term, start, pocet: pageSize })) as {
      pocetCelkem?: number;
      ekonomickeSubjekty?: unknown[];
    };
    const total = result?.pocetCelkem;
    check(typeof total === "number" && Number.isSafeInteger(total) && total >= 0, 502, "ares-incomplete");
    if (!total) return { total, matches: [], next: null };
    check(Array.isArray(result.ekonomickeSubjekty), 502, "ares-incomplete");
    const matches = result.ekonomickeSubjekty.slice(0, pageSize).map(suggestion);
    const next = start + pageSize;
    return { matches, total, next: next < total && next <= 995 ? next : null };
  };
  return { lookup, search };
}

export const createAresLookup = (request?: typeof fetch) => createAresClient(request).lookup;
