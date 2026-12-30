import { chart, postingPairs, type Invoice, type Settlement } from "@open-accounting/ontology";

export const money = (s: string) => {
  const [whole, part] = s.split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, " ") + "," + part;
};
export const date = (d: string) => d.split("-").reverse().join(".");

export const statuses = { unpaid: "Neuhrazeno", partial: "Částečně", paid: "Uhrazeno", late: "Po splatnosti" };
// Novák s.r.o. sample chart, Globální nastavení → Daně → DPH.
export function pairs(record: Invoice | Settlement) {
  const accounts = {
    ...chart,
    receivable: "311000",
    service: "602000",
    goods: "604000",
    bank: "221001",
    roundingGain: "648000",
    roundingLoss: "548000",
    outputVat: "rate" in record && record.rate === "mixed"
      ? chart.outputVat
      : "rate" in record && record.rate === 12 ? "343012" : "343021",
  };
  return postingPairs.run(record.entry, accounts);
}
