import { provisions } from "../legislation.js";

const section = provisions("2012-89", "Občanský zákoník", { validFrom: "2012-03-22", effectiveFrom: "2014-01-01" });

export const civil = {
  acceptance: section(
    "1740",
    null,
    "Rozlišení objednávky a jejího potvrzení",
    "partial",
    "0.2.0",
    "Z evidence podkladu nevyvozujeme uzavření smlouvy. Obsah přijetí ani odchylky neposuzujeme.",
  ),
  performance: section(
    "1744",
    null,
    "Evidence dodání i bez samostatného potvrzení",
    "partial",
    "0.2.0",
    "Zda jednání představuje přijetí nabídky, neposuzujeme.",
  ),
  business: section(
    "435(1)",
    null,
    "Identifikace firem a OSVČ na obchodních listinách",
    "partial",
    "0.1.0",
    "U dalších evidencí zadává údaje správce. Pravost zápisu neověřujeme.",
  ),
  discharge: section(
    "1908",
    null,
    "Zůstatek jistiny po úhradě",
    "partial",
    "0.1.0",
    "Chybí jiné způsoby zániku dluhu a příslušenství.",
  ),
  bank: section(
    "1957(1)",
    null,
    "Záznam zadaného data připsání bankovní platby",
    "partial",
    "0.1.0",
    "Chybí ověření podle podkladů poskytovatele a zvláštní způsoby platby.",
  ),
  overdue: section(
    "1968",
    null,
    "Označení neuhrazené jistiny po zadaném datu splatnosti",
    "partial",
    "0.1.0",
    "Samotné datum neurčuje odpovědnost za prodlení ani prodlení věřitele.",
  ),
  interest: section("1970", null, "Úroky z prodlení"),
} as const;
