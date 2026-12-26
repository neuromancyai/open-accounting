import { provisions } from "../legislation.js";

const section = provisions("2012-90", "Zákon o obchodních korporacích", {
  validFrom: "2012-03-22",
  effectiveFrom: "2014-01-01",
});

export const corporations = {
  profit: section("34", "Podíl na zisku a na jiných vlastních zdrojích", "Rozdělení zisku"),
  distribution: section(
    "40",
    "Omezení rozdělení a výplaty podílu na zisku nebo jiných vlastních zdrojích",
    "Omezení výplaty podílů",
  ),
  meeting: section("181", null, "Valná hromada společnosti s ručením omezeným"),
} as const;
