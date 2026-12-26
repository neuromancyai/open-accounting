import { provisions } from "../legislation.js";

const section = provisions("2006-262", "Zákoník práce", { validFrom: "2006-06-07", effectiveFrom: "2007-01-01" });

export const employment = {
  wages: section("109", "Mzda, plat a odměna z dohody", "Odměňování zaměstnanců"),
  payday: section("141", null, "Termíny výplaty mezd"),
  travel: section("156", "Druhy cestovních náhrad", "Druhy cestovních náhrad"),
} as const;
