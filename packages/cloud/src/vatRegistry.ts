import { Dic, VatRegistryResult } from "@open-accounting/ontology";
import { SaxesParser, type SaxesTagNS } from "saxes";
import { check, HttpError } from "./db.js";

export type VatLookup = (dic: string) => Promise<VatRegistryResult>;

// https://adisspr.mfcr.cz/pmd/dokumentace/webove-sluzby-spolehlivost-platcu
const endpoint = "https://adisrws.mfcr.cz/dpr/axis2/services/rozhraniCRPDPH.rozhraniCRPDPHSOAP";
const namespace = "http://adis.mfcr.cz/rozhraniCRPDPH/";
const soap = "http://schemas.xmlsoap.org/soap/envelope/";
const unavailable = "vat-registry-unavailable";
const subjectTypes: Record<string, VatRegistryResult["type"]> = {
  PLATCE_DPH: "payer",
  IDENTIFIKOVANA_OSOBA: "identified-person",
  SKUPINA_DPH: "vat-group",
  NESPOLEHLIVA_OSOBA: "unreliable-person",
  NENALEZEN: "not-found",
};

function readResult(dic: string, body: string): VatRegistryResult {
  const xml = new SaxesParser({ xmlns: true });
  const path: SaxesTagNS[] = [];
  const result: Partial<VatRegistryResult> = { dic };
  const accounts: VatRegistryResult["accounts"] = [];
  xml.on("doctype", () => {
    throw new HttpError(502, unavailable);
  });
  xml.on("opentag", (tag) => {
    const parent = path.at(-1);
    path.push(tag);
    check(path.length <= 16, 502, unavailable);
    // Both extended SOAP operations use the same response element.
    if (
      tag.uri !== namespace ||
      path[1]?.local !== "Body" ||
      path[1].uri !== soap ||
      path[2]?.local !== "StatusNespolehlivySubjektRozsirenyResponse"
    ) return;
    const a = tag.attributes;
    if (path.length === 4 && tag.local === "status") {
      check(!result.generatedOn && a.statusCode.value === "0" && !a.bezVypisuUctu, 502, unavailable);
      result.generatedOn = a.odpovedGenerovana.value;
    } else if (path.length === 4 && tag.local === "statusSubjektu") {
      check(!result.type && "CZ" + a.dic.value === dic, 502, unavailable);
      result.type = subjectTypes[a.typSubjektu.value];
      const flag = a.nespolehlivyPlatce.value;
      if (flag === "ANO" || flag === "NE") result.unreliable = flag === "ANO";
      else check(flag === "NENALEZEN", 502, unavailable);
      if (a.datumZverejneniNespolehlivosti) result.unreliableSince = a.datumZverejneniNespolehlivosti.value;
    } else if (parent?.local === "ucet" && path[3]?.local === "statusSubjektu" && path[4]?.local === "zverejneneUcty") {
      if (parent.attributes.datumZverejneniUkonceni) return;
      const publishedOn = parent.attributes.datumZverejneni.value;
      if (tag.local === "standardniUcet") {
        const prefix = a.predcisli?.value;
        const number = (prefix ? prefix + "-" : "") + a.cislo.value + "/" + a.kodBanky.value;
        accounts.push({ number, publishedOn });
      } else if (tag.local === "nestandardniUcet") {
        accounts.push({ number: a.cislo.value, publishedOn });
      }
    }
  });
  xml.on("closetag", () => path.pop());
  xml.write(body).close();
  return VatRegistryResult.parse({ ...result, accounts });
}

async function lookup(request: typeof fetch, dic: string) {
  try {
    const response = await request(endpoint, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(6000),
      headers: {
        "content-type": "text/xml; charset=utf-8",
        SOAPAction: '"' + namespace + 'getStatusNespolehlivySubjektRozsirenyV2"',
      },
      body: `<s:Envelope xmlns:s="${soap}"><s:Body>
        <StatusNespolehlivySubjektRozsirenyV2Request xmlns="${namespace}">
          <dic>${dic.slice(2)}</dic>
        </StatusNespolehlivySubjektRozsirenyV2Request>
      </s:Body></s:Envelope>`,
    });
    if (response.status === 429) throw new HttpError(429, "try-later");
    check(response.ok, 502, unavailable);
    return readResult(dic, await response.text());
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(502, unavailable);
  }
}

export function createVatLookup(request: typeof fetch = fetch): VatLookup {
  const pending = new Map<string, Promise<VatRegistryResult>>();
  const calls: number[] = [];
  return async (value) => {
    const parsed = Dic.safeParse(value);
    check(parsed.success, 400, "unsupported-dic");
    const dic = parsed.data;
    const existing = pending.get(dic);
    if (existing) return existing;

    // RWS permits four concurrent requests, 2,000 per hour and 10,000 per day.
    const now = Date.now();
    while (calls.length && calls[0] <= now - 86_400_000) calls.shift();
    if (pending.size >= 4 || calls.length >= 10_000 || (calls.at(-2000) ?? 0) > now - 3_600_000)
      throw new HttpError(429, "try-later");
    calls.push(now);
    const result = lookup(request, dic).finally(() => pending.delete(dic));
    pending.set(dic, result);
    return result;
  };
}
