import { Ico, type Company, type ContactRegistry, type Registration, type SubjectKind } from "@open-accounting/ontology";
import { z } from "zod";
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
export type AresContact = NonNullable<ContactRegistry["ares"]>;

const base = "https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty";
const pageSize = 5;
type AresData = {
  ico?: unknown;
  obchodniJmeno?: unknown;
  sidlo?: {
    textovaAdresa?: unknown;
    nazevUlice?: string;
    cisloDoAdresy?: string;
    cisloDomovni?: number;
    cisloOrientacni?: number;
    cisloOrientacniPismeno?: string;
    nazevObce?: string;
    psc?: number;
    pscTxt?: string;
    kodStatu?: string;
    kodAdresnihoMista?: number;
  };
  adresaDorucovaci?: { radekAdresy1?: string; radekAdresy2?: string; radekAdresy3?: string };
  dic?: unknown;
  dicSkDph?: string;
  pravniForma?: string;
  financniUrad?: string;
  datumVzniku?: string;
  datumZaniku?: string;
  datumAktualizace?: string;
  czNace?: string[];
  seznamRegistraci?: { stavZdrojeVr?: string; stavZdrojeRzp?: string; stavZdrojeRos?: string };
  dalsiUdaje?: { datovyZdroj?: string; spisovaZnacka?: string }[];
};

function address(seat: AresData["sidlo"]): AresContact["address"] {
  if (!seat) return;
  const orient = seat.cisloOrientacni == null ? "" : seat.cisloOrientacni + (seat.cisloOrientacniPismeno ?? "");
  const number = [seat.cisloDomovni, orient].filter(Boolean).join("/");
  const result = {
    street: seat.nazevUlice,
    houseNumber: seat.cisloDoAdresy || number || undefined,
    city: seat.nazevObce,
    postalCode: seat.pscTxt || seat.psc?.toString(),
    country: seat.kodStatu,
    addressId: seat.kodAdresnihoMista,
  };
  return Object.values(result).some(Boolean) ? result : undefined;
}

// Only import public ROS contacts belonging to this IČO. A missing ROS response
// is different from a current record with no listed data boxes.
const rosValue = z.object({ platnostUdajeRos: z.string().optional() });
const rosRecord = z.object({
  ico: z.string(),
  stavSubjektu: z.string(),
  kontaktniUdaje: rosValue.extend({ email: z.string().optional() }).optional(),
  datoveSchranky: z.array(rosValue.extend({ identifikatorDs: z.string() })).optional(),
});
const ros = z.object({ zaznamy: z.array(rosRecord) });

function rosContacts(ico: string, data: unknown): Pick<AresContact, "email" | "dataBoxes"> {
  const records = ros.safeParse(data).data?.zaznamy.filter((r) => r.ico === ico && r.stavSubjektu === "AKTIVNI");
  if (!records?.length) return {};
  const boxes = new Set<string>();
  let email: string | undefined;
  for (const { kontaktniUdaje, datoveSchranky } of records) {
    if (kontaktniUdaje?.email && kontaktniUdaje.platnostUdajeRos !== "nespravny")
      email ??= z.email().max(254).safeParse(kontaktniUdaje.email.trim()).data;
    for (const box of datoveSchranky ?? []) {
      if (box.platnostUdajeRos !== "nespravny" && /^[a-z0-9]{7}$/i.test(box.identifikatorDs))
        boxes.add(box.identifikatorDs);
    }
  }
  return { dataBoxes: [...boxes].sort(), email };
}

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
  async function read(ico: string) {
    check(Ico.safeParse(ico).success, 400, "invalid-ico");
    const data = (await send("/" + ico)) as AresData;
    const result = suggestion(data);
    check(result.ico === ico, 502, "ares-incomplete");
    return { data, result };
  }
  const lookup: CompanyLookup = async (ico) => (await read(ico)).result;
  async function contact(ico: string): Promise<AresContact> {
    const { data, result } = await read(ico);
    const delivery = data.adresaDorucovaci;
    const rosData =
      data.seznamRegistraci?.stavZdrojeRos === "NEEXISTUJICI"
        ? undefined
        : await send("-ros/" + ico).catch((error) => {
            if (error instanceof HttpError && error.status === 404) return undefined;
            throw error;
          });
    return {
      ...result,
      legalForm: data.pravniForma,
      vatGroupDic: data.dicSkDph,
      foundedOn: data.datumVzniku,
      endedOn: data.datumZaniku,
      updatedOn: data.datumAktualizace,
      taxOffice: data.financniUrad,
      activities: data.czNace,
      address: address(data.sidlo),
      deliveryAddress:
        [delivery?.radekAdresy1, delivery?.radekAdresy2, delivery?.radekAdresy3].filter(Boolean).join(", ") || undefined,
      ...rosContacts(ico, rosData),
    };
  }
  const search: CompanySearch = async ({ name, start }) => {
    const term = name.trim().replace(/\s+/gu, " ");
    check(term.length >= 3 && term.length <= 160 && /[\p{L}\p{N}]/u.test(term), 400, "ares-refine");
    check(Number.isSafeInteger(start) && start >= 0 && start <= 995, 400, "invalid-request");
    const result = (await send("/vyhledat", { obchodniJmeno: term, start, pocet: pageSize })) as {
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
  return { lookup, search, contact };
}

export const createAresLookup = (request?: typeof fetch) => createAresClient(request).lookup;
