import { provisions } from "../legislation.js";

const section = provisions("2002-500", "Vyhláška pro podnikatele", {
  validFrom: "2002-12-05",
  effectiveFrom: "2003-01-01",
});

export const decree = {
  presentation: section("3", null, "Uspořádání a rozsah účetních výkazů"),
  groups: section(
    "45",
    null,
    "Vybrané účtové skupiny z přílohy č. 4",
    "partial",
    "0.1.0",
    "Ostatní skupiny zatím chybí.",
  ),
  accounts: section(
    "46",
    null,
    "Výběr účtů v rámci skupiny",
    "partial",
    "0.1.0",
    "Chybí vlastní účtové rozvrhy a analytické účty.",
  ),
  assetCost: section(
    "47",
    "Způsoby oceňování dlouhodobého nehmotného a hmotného majetku a vymezení nákladů s jeho pořízením souvisejících",
    "Pořizovací cena dlouhodobého majetku",
  ),
  stockCost: section(
    "49",
    "Způsoby oceňování zásob a vymezení nákladů s jejich pořízením souvisejících",
    "Oceňování zásob",
  ),
  depreciation: section("56", "Odpisování majetku", "Účetní odpisy"),
  fx: section("60", "Metoda kursových rozdílů", "Kurzové rozdíly"),
} as const;
