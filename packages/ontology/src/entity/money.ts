import { requireFact } from "../diagnostics.js";
import { Amount } from "./primitive.js";

/** The wire format always uses decimal CZK strings. No binary floats for money. */
export function minor(value: string): bigint {
  requireFact(Amount.safeParse(value).success, "invalid-czk");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

export function signedMinor(value: string): bigint {
  return value.startsWith("-") ? -minor(value.slice(1)) : minor(value);
}

export function czk(value: bigint): string {
  requireFact(value >= 0n, "negative-czk");
  return `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;
}
