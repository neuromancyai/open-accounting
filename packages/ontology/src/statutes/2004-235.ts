import { z } from "zod";
import { ProfileDay, Amount } from "../entity/primitive.js";
import { parseContract } from "../diagnostics.js";
import type { VatStatus } from "../entity/subject.js";
import type { Rate, SaleRate } from "../entity/invoice.js";
import { day, requireFact } from "../diagnostics.js";
import { minor, czk } from "../entity/money.js";
import { provisions } from "../legislation.js";

const section = provisions("2004-235", "Zákon o dani z přidané hodnoty", {
  validFrom: "2004-04-23",
  effectiveFrom: "2004-05-01",
});

export const vat = {
  identified: section(
    "6h",
    null,
    "Identifikovaná osoba u běžného tuzemského prodeje",
    "partial",
    "0.2.0",
    "Chybí podmínky registrace a zahraniční plnění.",
  ),
  domesticExemption: section(
    "50(1)",
    "Plnění osvobozená v režimu pro malé podniky v tuzemsku",
    "Tuzemská plnění českých neplátců bez DPH",
    "partial",
    "0.2.0",
    "Chybí zahraniční osoby a zvláštní plnění.",
  ),
  registerPayer: section(
    "94",
    "Povinná registrace plátce",
    "Evidence registrovaného plátce DPH",
    "partial",
    "0.2.0",
    "Neurčujeme vznik registrace ani lhůty.",
  ),
  registerIdentified: section(
    "97",
    "Registrace identifikované osoby",
    "Evidence registrované identifikované osoby",
    "partial",
    "0.2.0",
    "Neurčujeme vznik registrace ani lhůty.",
  ),
  registration: section("6", null, "Registrace k DPH a obrat"),
  taxPoint: section(
    "20a",
    "Vznik povinnosti přiznat daň při dodání zboží a poskytnutí služby",
    "Běžné tuzemské plnění bez zálohy",
    "partial",
    "0.1.0",
    "Zálohy řeší samostatné pravidlo pro přijetí úplaty. Chybí výjimky.",
  ),
  advanceTiming: section(
    "20a(2), (3)",
    "Vznik povinnosti přiznat daň při dodání zboží a poskytnutí služby",
    "Přijetí úplaty před plněním u tuzemského plátce a určitost plnění",
    "partial",
    "0.2.0",
    "Pouze běžná tuzemská zdanitelná plnění mezi podnikateli.",
  ),
  advanceBase: section(
    "37a(1)",
    "Základ daně při uskutečnění zdanitelného plnění, pokud vznikla povinnost přiznat daň z úplaty přijaté před uskutečněním tohoto zdanitelného plnění",
    "Rozdíl základu při plnění a již přiznaných základů ze záloh",
    "partial",
    "0.2.0",
    "Výpočet daně při jediné sazbě a nezáporném rozdílu. Bez zaúčtování vyúčtování.",
  ),
  supply: section(
    "21(1), (3)",
    "Uskutečnění zdanitelného plnění při dodání zboží a poskytnutí služby",
    "Dodání zboží nebo poskytnutí služby nejpozději v den vystavení dokladu",
    "partial",
    "0.1.0",
    "Chybí fakturace předem, průběžná a zvláštní plnění.",
  ),
  issue: section(
    "28(1), (8)",
    "Pravidla pro vystavování daňových dokladů v tuzemsku",
    "Vystavení dokladu mezi podnikateli a upozornění na patnáctidenní lhůtu",
    "partial",
    "0.1.0",
    "Chybí posuny lhůt, doručení a další lhůty.",
  ),
  details: section(
    "29(1), (3), (4)",
    "Náležitosti daňového dokladu",
    "Náležitosti běžného daňového dokladu s DIČ odběratele, pokud mu bylo přiděleno",
    "partial",
    "0.1.0",
    "Chybí výjimky, zvláštní údaje a další typy dokladů.",
  ),
  authenticity: section(
    "34",
    null,
    "Vazba podkladu na plnění a otisk původního souboru",
    "partial",
    "0.2.0",
    "Samotný otisk ani vazba nedokládají původ, čitelnost nebo skutečné poskytnutí plnění.",
  ),
  vatRetention: section("35", "Obecné ustanovení o uchovávání daňových dokladů", "Uchovávání daňových dokladů"),
  base: section(
    "36",
    "Základ daně",
    "Jednotkové ceny bez DPH u tuzemských prodejů",
    "partial",
    "0.1.0",
    "Chybí slevy, vedlejší výdaje, zálohy a zvláštní základy daně.",
  ),
  rounding: section(
    "36(5)",
    "Základ daně",
    "Vyloučení zaokrouhlení úhrady na celé koruny ze základu daně",
    "partial",
    "0.1.0",
    "Chybí slevy a zvláštní způsoby stanovení ceny.",
  ),
  calculation: section(
    "37",
    "Výpočet daně u dodání zboží a poskytnutí služby",
    "Výpočet DPH z částky s daní nebo bez daně podle zadané tuzemské sazby",
    "scoped",
    "0.1.0",
    "Zaokrouhlení na haléře je samostatné pravidlo aplikace.",
  ),
  vatAdjustment: section(
    "42",
    "Oprava základu daně",
    "Evidence údajů o změně základu a dni opravy",
    "partial",
    "0.2.0",
    "Uživatel určuje rozhodné skutečnosti. Bez automatické opravy daňové evidence.",
  ),
  creditNote: section(
    "45",
    "Opravný daňový doklad",
    "Vazba na původní doklad, důvod, den a rozdíly základu, daně a celkové částky",
    "partial",
    "0.2.0",
    "Evidence změny jedné faktury s jednou sazbou. Bez posouzení důvodu, přiznání a lhůt.",
  ),
  rate: section(
    "47(1)–(4)",
    "Sazby daně u zdanitelného plnění",
    "Použití zadané sazby DPH 12 % nebo 21 %",
    "partial",
    "0.1.0",
    "Aplikace sama nezařazuje zboží a služby podle příloh a výjimek.",
  ),
  deduction: section("72", "Nárok na odpočet daně", "Nárok na odpočet DPH"),
  reverseCharge: section("92a", "Základní ustanovení", "Tuzemský režim přenesení daňové povinnosti"),
  vatFilingPeriod: section(
    "99", "Zdaňovací období", "Měsíční zdaňovací období plátce DPH",
    "partial", "0.2.0", "Evidujeme volbu plátce bez výpočtu lhůt pro podání.",
  ),
  vatFilingPeriodChange: section(
    "99a", "Změna zdaňovacího období", "Evidence změn mezi měsíčním a čtvrtletním obdobím",
    "partial", "0.2.0", "Neověřujeme podmínky ani oznámení změny správci daně.",
  ),
  vatRecords: section(
    "100",
    "Evidence pro účely daně z přidané hodnoty",
    "Tuzemská DPH na výstupu podle data plnění",
    "partial",
    "0.2.0",
    "Chybí vstupy, majetek, zahraniční plnění a přiznání.",
  ),
  returns: section("101", "Obecná ustanovení o daňovém přiznání", "Přiznání k DPH"),
  controlStatement: section("101c", "Povinnost podat kontrolní hlášení", "Povinnost podat kontrolní hlášení"),
} as const;

export type Basis = "net" | "gross";

/** Payment terms select the precision. The tax calculation stays unchanged. */
export const invoicePayable = {
  id: "cz.vat.payable",
  sources: [vat.rounding],
  run(gross: string, precision: "haler" | "koruna" = "haler") {
    requireFact(precision === "haler" || precision === "koruna", "unsupported-precision");
    const raw = minor(gross);
    const total = precision === "koruna" ? ((raw + 50n) / 100n) * 100n : raw;
    requireFact(total > 0n, "positive-amount");
    return { total: czk(total), difference: total - raw };
  },
} as const;

/** Ordinary domestic goods or services, no advance payments. */
export const supplyTiming = {
  id: "cz.vat.supply-timing",
  sources: [vat.taxPoint, vat.supply, vat.issue],
  run(suppliedOn: string, issuedOn: string) {
    day(suppliedOn, "suppliedOn");
    day(issuedOn, "issuedOn");
    requireFact(suppliedOn <= issuedOn, "advance-not-supported", "issuedOn");
    // A conservative review threshold. Deadline adjustments need a separate calendar contract.
    const elapsed = (Date.parse(issuedOn) - Date.parse(suppliedOn)) / 86_400_000;
    requireFact(elapsed <= 15, "issue-deadline-review", "issuedOn");
    return { taxableOn: suppliedOn, issuedOn };
  },
} as const;

// This profile rounds the tax once per supply, half up to a haléř. Product policy.
function roundRatio(numerator: bigint, denominator: bigint) {
  return (numerator * 2n + denominator) / (denominator * 2n);
}

export const calculateVat = {
  id: "cz.vat.calculate",
  sources: [vat.rate, vat.calculation],
  run(amount: string, basis: Basis, rate: Rate, taxableOn: string) {
    day(taxableOn, "taxableOn");
    requireFact(rate === 12 || rate === 21, "unsupported-rate", "rate");
    requireFact(basis === "net" || basis === "gross", "unsupported-basis");
    const value = minor(amount);
    requireFact(value > 0n, "positive-amount");
    const tax = roundRatio(value * BigInt(rate), BigInt(basis === "net" ? 100 : 100 + rate));
    const net = basis === "net" ? value : value - tax;
    return { taxableOn, rate, net: czk(net), vat: czk(tax), gross: czk(net + tax) };
  },
} as const;

/** Null means no VAT charged. It is never a 0% tax rate. */
export const domesticSaleTax = {
  id: "cz.vat.domestic-sale",
  sources: [vat.domesticExemption, vat.identified, vat.rate, vat.calculation],
  run(status: VatStatus, amount: string, rate: SaleRate, suppliedOn: string) {
    if (status === "payer") {
      requireFact(rate !== null, "unsupported-rate", "rate");
      return calculateVat.run(amount, "net", rate, suppliedOn);
    }
    requireFact(status === "non-payer" || status === "identified-person", "invalid-vat-status");
    requireFact(rate === null, "vat-not-applicable", "rate");
    day(suppliedOn, "suppliedOn");
    const value = minor(amount);
    requireFact(value > 0n, "positive-amount");
    return { taxableOn: null, rate: null, net: czk(value), vat: "0.00", gross: czk(value) };
  },
} as const;

// Ordinary taxable Czech B2B supply by a VAT payer. The caller establishes receipt before supply.
const AdvanceEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("request") }),
  z.object({
    type: z.literal("payment-before-supply"),
    receivedOn: ProfileDay,
    subjectKnown: z.boolean(),
    rateKnown: z.boolean(),
    placeKnown: z.boolean(),
  }),
]);
export const advanceTaxPoint = {
  id: "cz.vat.advance.tax-point",
  sources: [vat.advanceTiming, vat.issue],
  schema: AdvanceEvent,
  run(input: z.infer<typeof AdvanceEvent>) {
    const event = parseContract(AdvanceEvent, input, "cz.vat.advance.tax-point");
    const taxableOn =
      event.type === "payment-before-supply" && event.subjectKnown && event.rateKnown && event.placeKnown
        ? event.receivedOn
        : null;
    return { taxableOn, requiresAdvanceTaxDocument: taxableOn !== null };
  },
} as const;

// Inputs are taxable bases from § 36, never gross requests. A negative difference is valid.
const FinalBase = z.object({ supplyBase: Amount, declaredBases: z.array(Amount).min(1) });
export const finalAdvanceBase = {
  id: "cz.vat.advance.final-base",
  sources: [vat.advanceBase, vat.base],
  schema: FinalBase,
  run(input: z.infer<typeof FinalBase>) {
    const { supplyBase, declaredBases } = parseContract(FinalBase, input, "cz.vat.advance.final-base");
    const delta = declaredBases.reduce((rest, amount) => rest - minor(amount), minor(supplyBase));
    return delta < 0n ? "-" + czk(-delta) : czk(delta);
  },
} as const;
