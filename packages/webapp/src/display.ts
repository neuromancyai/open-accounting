import { czk, legacyPostingAccounts, minor, postingPairs, type Account, type Invoice, type Settlement } from "@open-accounting/ontology";

export const money = (s: string) => {
  const [whole, part] = s.split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, " ") + "," + part;
};
export const date = (d: string) => d.split("-").reverse().join(".");

export const statuses = { unpaid: "Neuhrazeno", partial: "Částečně", paid: "Uhrazeno", late: "Po splatnosti" };
type DisplayPair = { debit: string; credit: string; amount: string; kind: Account; items: number[] };

export function pairs(record: Invoice | Settlement, groupItems = false) {
  if (!record.entry) return [];
  const legacyAccounts = legacyPostingAccounts(record);
  const rows: DisplayPair[] = [];
  const groups = new Map<string, DisplayPair>();
  const credits = record.entry.lines.filter((l) => l.side === "credit");
  for (const [index, pair] of postingPairs.run(record.entry, legacyAccounts).entries()) {
    const { accountId: kind, itemIndex } = credits[index];
    const row = { ...pair, kind, items: itemIndex === undefined ? [] : [itemIndex] };
    if (!groupItems || itemIndex === undefined || !("items" in record)) {
      rows.push(row);
      continue;
    }
    // Keep different rates separate even if the preset posts both to the same account.
    const key = [pair.debit, pair.credit, record.items[itemIndex].tax.rate, kind === "outputVat"].join("/");
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(itemIndex);
      existing.amount = czk(minor(existing.amount) + minor(row.amount));
    } else {
      groups.set(key, row);
      rows.push(row);
    }
  }
  return rows;
}
