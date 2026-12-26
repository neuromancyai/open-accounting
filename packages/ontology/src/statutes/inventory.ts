import { instrument } from "../legislation.js";

// Discovery queue. An instrument in this list still needs section-level applicability research.
export const inventory = [
  instrument("1992-593", "Zákon o rezervách pro zjištění základu daně z příjmů", {
    validFrom: "1992-12-21",
    effectiveFrom: "1993-01-01",
  }),
  instrument("2013-351", "Nařízení vlády o úrocích z prodlení a nákladech spojených s uplatněním pohledávky", {
    validFrom: "2013-11-08",
    effectiveFrom: "2014-01-01",
  }),
  instrument("2004-254", "Zákon o omezení plateb v hotovosti", {
    validFrom: "2004-04-30",
    effectiveFrom: "2004-07-01",
  }),
  instrument("1992-589", "Zákon o pojistném na sociální zabezpečení a příspěvku na státní politiku zaměstnanosti", {
    validFrom: "1992-12-17",
    effectiveFrom: "1993-01-01",
  }),
  instrument("1991-582", "Zákon o organizaci a provádění sociálního zabezpečení", {
    validFrom: "1991-12-31",
    effectiveFrom: "1992-01-01",
  }),
  instrument("1995-155", "Zákon o důchodovém pojištění", { validFrom: "1995-08-04", effectiveFrom: "1996-01-01" }),
  instrument("2006-187", "Zákon o nemocenském pojištění", { validFrom: "2006-05-12", effectiveFrom: "2009-01-01" }),
  instrument("1997-48", "Zákon o veřejném zdravotním pojištění", {
    validFrom: "1997-03-28",
    effectiveFrom: "1997-04-01",
  }),
  instrument("1992-592", "Zákon o pojistném na veřejné zdravotní pojištění", {
    validFrom: "1992-12-21",
    effectiveFrom: "1993-01-01",
  }),
  instrument("2025-323", "Zákon o jednotném měsíčním hlášení zaměstnavatele", {
    validFrom: "2025-09-03",
    effectiveFrom: "2026-01-01",
  }),
  instrument("2019-110", "Zákon o zpracování osobních údajů", { validFrom: "2019-04-24", effectiveFrom: "2019-04-24" }),
];

export const standards = {
  title: "České účetní standardy pro podnikatele",
  official:
    "https://mf.gov.cz/cs/dane-a-ucetnictvi/ucetnictvi/ucetnictvi-podnikatelu-a-neziskoveho-sek/ceske-ucetni-standardy-pro-podnikatele-a/2016/ceske-ucetni-standardy-pro-ucetni-jednot-24262",
};
