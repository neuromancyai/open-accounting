import { accounting } from "./1991-563.js";
import { decree } from "./2002-500.js";
import { vat } from "./2004-235.js";
import { civil } from "./2012-89.js";
import { income } from "./1992-586.js";
import { procedure } from "./2009-280.js";
import { corporations } from "./2012-90.js";
import { employment } from "./2006-262.js";

export const law = {
  ...accounting,
  ...decree,
  ...vat,
  ...civil,
  ...income,
  ...procedure,
  ...corporations,
  ...employment,
} as const;
