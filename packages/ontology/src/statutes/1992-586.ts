import { provisions } from "../legislation.js";

const section = provisions("1992-586", "Zákon o daních z příjmů", {
  validFrom: "1992-12-18",
  effectiveFrom: "1993-01-01",
});

export const income = {
  flatTaxVat: section(
    "2a(1)(a)(3)",
    "Poplatník v paušálním režimu",
    "Paušální režim a vztah k DPH",
    "partial",
    "0.2.0",
    "Neověřujeme vznik registrační povinnosti ani ostatní podmínky.",
  ),
  flatTax: section(
    "7a(1)(c)",
    "Paušální daň",
    "Paušální daň u OSVČ s ohledem na vztah k DPH",
    "partial",
    "0.2.0",
    "Chybí vstup, pásma, výpočet a ověření všech podmínek.",
  ),
  individualExpenses: section(
    "7(7), (8), (13)",
    "Příjmy ze samostatné činnosti",
    "Skutečné výdaje, výdajový paušál a evidence příjmů",
    "partial",
    "0.2.0",
    "Chybí sazby, limity, výjimky a přechody.",
  ),
  taxRecords: section(
    "7b",
    "Daňová evidence",
    "Bankovní příjmy, pohledávky a přijaté doklady",
    "partial",
    "0.2.0",
    "Chybí platby výdajů, další majetek, inventura a uzávěrka.",
  ),
  startingPoint: section(
    "23(2)",
    "Základ daně",
    "Rozlišení výnosů a přijatých plateb z prodeje",
    "partial",
    "0.2.0",
    "Chybí náklady, další příjmy a úpravy základu daně.",
  ),
  baseIncome: section("23", "Základ daně", "Úpravy základu daně z příjmů"),
  expenses: section("24", null, "Daňová uznatelnost výdajů"),
  taxAssets: section("26", null, "Daňové odpisy"),
  payrollTax: section(
    "38h",
    "Vybírání a placení záloh na daň a daně z příjmů fyzických osob ze závislé činnosti",
    "Zálohy na daň ze mzdy",
  ),
} as const;
