import { randomUUID } from "node:crypto";
import { UniqueConstraintViolationException } from "@mikro-orm/core";
import {
  ContactInput, Dic, EconomicSubject, Ico, registeredContact, type WorkOperation,
} from "@open-accounting/ontology";
import { check, EconomicSubjectRow, type Database, type EM } from "./db.js";
import type { AresContact, CompanySearch, RegistryResults } from "./ares.js";
import type { VatLookup } from "./vatRegistry.js";

// Only public source data enters this table. It has no workspace, contact or user fields.
export function createEconomicRegistry(
  db: Database,
  lookup: (ico: string) => Promise<AresContact>,
  search: CompanySearch,
  vatLookup: VatLookup,
) {
  const pending = new Map<string, Promise<EconomicSubject>>();
  const pages = new Map<string, Promise<RegistryResults>>();

  async function load(ico: string): Promise<EconomicSubject> {
    const em = db.em.fork();
    const stored = await em.findOne(EconomicSubjectRow, { ico });
    if (stored) return EconomicSubject.parse(stored);

    const ares = await lookup(ico);
    check(ares.ico === ico && ares.name && ares.seat, 502, "ares-incomplete");
    // Only the DIČ supplied by ARES may be associated with an IČO in the shared registry.
    const vatId = ares.vatGroupDic || ares.dic;
    check(!vatId || Dic.safeParse(vatId).success, 502, "ares-incomplete");
    const vat = vatId ? await vatLookup(vatId) : undefined;
    check(!vat || vat.dic === vatId, 502, "vat-registry-unavailable");
    // The SQL driver's native insert maps explicit undefined properties to null.
    // Use the same JSON representation as the snapshot in the API and in history.
    const registry = JSON.parse(JSON.stringify({ checkedAt: Date.now(), ares, vat }));
    const record = EconomicSubject.safeParse({ id: randomUUID(), registry });
    check(record.success, 502, "ares-incomplete");
    registeredContact(record.data);
    try {
      await em.insert(EconomicSubjectRow, { ...record.data, ico, dic: ares.dic || null });
      return record.data;
    } catch (error) {
      // Another server may have completed the same first lookup.
      if (!(error instanceof UniqueConstraintViolationException)) throw error;
      return EconomicSubject.parse(await db.em.fork().findOneOrFail(EconomicSubjectRow, { ico }));
    }
  }

  function byIco(ico: string) {
    check(Ico.safeParse(ico).success, 400, "invalid-ico");
    const existing = pending.get(ico);
    if (existing) return existing;
    const result = load(ico).finally(() => pending.delete(ico));
    pending.set(ico, result);
    return result;
  }

  async function byDic(dic: string) {
    check(Dic.safeParse(dic).success, 400, "unsupported-dic");
    const matches = await db.em.fork().find(EconomicSubjectRow, { dic }, { limit: 2 });
    if (matches.length === 1) return EconomicSubject.parse(matches[0]);
    const ico = dic.slice(2);
    check(!matches.length && Ico.safeParse(ico).success, 404, "ares-not-found");
    const result = await byIco(ico);
    check(result.registry.ares.dic === dic, 404, "ares-not-found");
    return result;
  }

  // Autocomplete pages are hints, not confirmed identities. Bound the cache of partial search terms.
  const byName: CompanySearch = ({ name, start }) => {
    const term = name.trim().replace(/\s+/gu, " ");
    const key = JSON.stringify([term.toLocaleLowerCase("cs"), start]);
    const cached = pages.get(key);
    if (cached) return cached;
    if (pages.size >= 500) pages.delete(pages.keys().next().value!);
    const page = search({ name: term, start }).catch((error) => {
      pages.delete(key);
      throw error;
    });
    pages.set(key, page);
    return page;
  };

  return { byIco, byDic, byName };
}

export async function checkNewContact(em: EM, input: ContactInput) {
  const { people, bankAccounts, ...identity } = ContactInput.parse(input);
  check(identity.ico, 422, "invalid-ico");
  check(identity.economicSubjectId, 422, "contact-mismatch");
  const row = await em.findOne(EconomicSubjectRow, { id: identity.economicSubjectId, ico: identity.ico });
  check(row && JSON.stringify(identity) === JSON.stringify(registeredContact(row)), 422, "contact-mismatch");
}

export async function checkNewRegistries(em: EM, operations: WorkOperation[]) {
  for (const { command } of operations) {
    if (command.type === "contact" && !command.id) await checkNewContact(em, command.data);
  }
}
