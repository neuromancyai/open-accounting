import { z } from "zod";
import { parseContract, requireFact } from "../diagnostics.js";
import type { Book } from "../entity/book.js";
import { Direction, type DocumentKind } from "../entity/document.js";
import { DateOnly, requiredText } from "../entity/primitive.js";
import { law } from "../statutes/index.js";
import { profile } from "../parameters.js";
import type { Command } from "./execute.js";

// Registers identify the existing invoice pages. Series are assigned independently of routing.
export const registers = ["invoice", "issuedAdvance", "purchase", "receivedAdvance"] as const;
export type Register = (typeof registers)[number];
export const numberedKinds = ["invoice", "advance", "advance-tax", "final", "correction"] as const;
export type NumberedKind = (typeof numberedKinds)[number];
const typeCodes: Record<NumberedKind, string> = {
  invoice: "FA", advance: "ZF", "advance-tax": "DP", final: "VY", correction: "OD",
};
export const documentTypeToken = "{TT}";
function numberedKind(kind: DocumentKind): NumberedKind {
  return kind === "receipt" || kind === "other" ? "invoice" : kind;
}

const resets = ["never", "yearly", "monthly"] as const;
const counterToken = /\{N(?::([1-9]|10))?\}/;
const yearToken = /\{YYYY\}|\{YY\}/;
const maxDigits = 10;
const maxNumberLength = 40;

export function suggestedReset(template: string) {
  if (!yearToken.test(template)) return "never";
  return template.includes("{MM}") ? "monthly" : "yearly";
}

function parts(template: string) {
  const match = counterToken.exec(template);
  if (!match) return;
  const before = template.slice(0, match.index);
  const after = template.slice(match.index + match[0].length);
  const literals = (before + "#" + after).replace(/\{YYYY\}|\{YY\}/, "").replace("{MM}", "").replace(documentTypeToken, "");
  if (!/^[a-zA-Z0-9_/-]*#[a-zA-Z0-9_/-]*$/.test(literals)) return;
  const width = Number(match[1] ?? 0);
  const length = expand(before, "2000-01-01").length + expand(after, "2000-01-01").length + (width || maxDigits);
  if (length > maxNumberLength) return;
  return { before, after, width, max: 10 ** (width || maxDigits) - 1 };
}

function expand(text: string, date: string, kind: NumberedKind = "invoice") {
  return text.replace("{YYYY}", date.slice(0, 4)).replace("{YY}", date.slice(2, 4))
    .replace("{MM}", date.slice(5, 7)).replace(documentTypeToken, typeCodes[kind]);
}

export const NumberRule = z.object({
  id: requiredText(64),
  version: z.int().positive().optional(),
  name: requiredText(80),
  direction: Direction,
  kinds: z.array(z.enum(numberedKinds)).min(1, "invalid-series").max(numberedKinds.length, "invalid-series"),
  template: z.string().trim().max(64, "series-template"),
  first: z.number({ error: "series-start" }).int("series-start").min(1, "series-start"),
  reset: z.enum(resets),
  counterScope: z.enum(["perType", "shared"]).optional(),
}).superRefine((rule, ctx) => {
  const pattern = parts(rule.template);
  if (!pattern) ctx.addIssue({ code: "custom", path: ["template"], message: "series-template" });
  if (pattern && rule.first > pattern.max)
    ctx.addIssue({ code: "custom", path: ["first"], message: "series-start" });
  if (rule.reset !== "never" && !yearToken.test(rule.template))
    ctx.addIssue({ code: "custom", path: ["reset"], message: "series-year" });
  else if (rule.reset === "monthly" && !rule.template.includes("{MM}"))
    ctx.addIssue({ code: "custom", path: ["reset"], message: "series-month" });
  if (rule.counterScope === "perType" && !rule.template.includes(documentTypeToken))
    ctx.addIssue({ code: "custom", path: ["template"], message: "series-type" });
  if (new Set(rule.kinds).size !== rule.kinds.length)
    ctx.addIssue({ code: "custom", path: ["kinds"], message: "invalid-series" });
});
export type NumberRule = z.infer<typeof NumberRule>;

export function defaultSeries(): NumberRule[] {
  const invoiceKinds = numberedKinds.filter((kind) => kind !== "advance");
  const rule = (id: Register, name: string, direction: Direction, code: string): NumberRule => ({
    id, name, direction, kinds: id.endsWith("Advance") ? ["advance"] : [...invoiceKinds],
    template: "{YY}" + code + "{N:5}", first: 1, reset: "yearly",
  });
  return [
    rule("invoice", "Vydané faktury", "issued", "01"),
    rule("issuedAdvance", "Vydané zálohové faktury", "issued", "08"),
    rule("purchase", "Přijaté faktury", "received", "11"),
    rule("receivedAdvance", "Přijaté zálohové faktury", "received", "18"),
  ];
}

// Upgrade the original four prefix settings on read. Preserve custom prefixes literally.
const oldRule = z.object({ prefix: z.string().trim().regex(/^[A-Za-z0-9_/-]{1,35}$/), first: z.number() });
const oldSeries = z.record(z.enum(registers), oldRule);
function upgradeSeries(input: unknown) {
  if (Array.isArray(input)) return input;
  const legacy = oldSeries.safeParse(input);
  if (!legacy.success) return input;
  const rules = defaultSeries();
  return rules.map((rule) => {
    const { prefix, first } = legacy.data[rule.id as Register];
    // Keep an old literal if expanding its year would collide with another saved prefix.
    const standard = expand(rule.template, profile.from) === prefix + "{N:5}" &&
      !registers.some((key) => key !== rule.id && overlap(shapes(rule)[0], legacy.data[key].prefix + "#####"));
    return standard ? { ...rule, first } : { ...rule, first, template: prefix + "{N:5}", reset: "never" };
  });
}

// Compare possible number shapes, including A-{N:3} versus A-0{N:2}.
function shapes({ template, kinds }: NumberRule) {
  const pattern = parts(template);
  if (!pattern) return [];
  const months = template.includes("{MM}")
    ? Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"))
    : ["01"];
  const widths = pattern.width ? [pattern.width] : Array.from({ length: maxDigits }, (_, i) => i + 1);
  const types = template.includes(documentTypeToken) ? kinds : kinds.slice(0, 1);
  return types.flatMap((kind) => months.flatMap((month) => {
    const mask = (part: string) => expand(part.toUpperCase(), "####-" + month + "-01", kind);
    const before = mask(pattern.before), after = mask(pattern.after);
    return widths.map((width) => before + "#".repeat(width) + after);
  }));
}
function overlap(a: string, b: string) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    if (a[i] === "#" && /\d/.test(b[i])) continue;
    if (b[i] === "#" && /\d/.test(a[i])) continue;
    return false;
  }
  return true;
}

export const NumberSeries = z.preprocess(upgradeSeries, z.array(NumberRule)
  .max(100, "invalid-series").superRefine((rules, ctx) => {
    if (rules.length > 100) return;
    const ids = new Set<string>();
    // Two masks can overlap only if their non-numeric characters are identical.
    const masks = new Map<string, string[]>();
    for (const [index, rule] of rules.entries()) {
      let duplicate = ids.has(rule.id);
      for (const shape of shapes(rule)) {
        const key = shape.replace(/\d/g, "#");
        const group = masks.get(key) ?? [];
        if (group.some((mask) => overlap(shape, mask))) duplicate = true;
        group.push(shape);
        masks.set(key, group);
      }
      if (duplicate)
        ctx.addIssue({ code: "custom", path: [index, "template"], message: "duplicate-series" });
      ids.add(rule.id);
    }
  }));
export type NumberSeries = z.infer<typeof NumberSeries>;

export function seriesFor(series: NumberSeries, direction: Direction, kind: DocumentKind) {
  const type = numberedKind(kind);
  return series.filter((rule) => rule.direction === direction && rule.kinds.includes(type));
}

export function validateNumberSeries(series: NumberSeries, command: Command) {
  if (command.type === "settle") return;
  const { numberSeriesId, numberSeriesVersion } = command.data;
  if (!numberSeriesId) {
    requireFact(numberSeriesVersion === undefined, "series-mismatch", "numberSeriesId");
    return;
  }
  const direction = command.type === "issue" ? "issued" : command.type === "receive" ? "received" : command.data.direction;
  const kind = command.type === "document" ? command.data.kind : command.type === "advance" ? "advance" : "invoice";
  const rule = seriesFor(series, direction, kind).find((r) => r.id === numberSeriesId);
  requireFact(rule, "series-mismatch", "numberSeriesId");
  requireFact(numberSeriesVersion === undefined || numberSeriesVersion === (rule.version ?? 1),
    "series-changed", "numberSeriesVersion");
  return { rule, kind: numberedKind(kind) };
}

type NumberedRecord = {
  id: string;
  kind?: DocumentKind;
  number: string;
  numberSeriesId?: string;
  numberSeriesVersion?: number;
  sequenceNumber?: number;
  issuedOn: string;
  receivedOn?: string;
};

export function issuedRecords(book: Book): readonly NumberedRecord[] {
  const others = [...(book.supporting ?? []), ...(book.advances ?? [])].filter((d) => d.direction === "issued");
  if (!others.length) return book.invoices;
  const records = [...book.invoices, ...others];
  if (!book.issuedRecordOrder) return records;
  const byId = new Map(records.map((row) => [row.id, row]));
  return book.issuedRecordOrder.flatMap((id) => byId.get(id) ?? []);
}

type Pattern = NonNullable<ReturnType<typeof parts>>;

function readCounter(pattern: Pattern, row: NumberedRecord, date: string, kind: NumberedKind) {
  const left = expand(pattern.before, date, kind).toUpperCase();
  const right = expand(pattern.after, date, kind).toUpperCase();
  const number = row.number.toUpperCase();
  if (!number.startsWith(left) || !number.endsWith(right)) return;
  const digits = number.slice(left.length, number.length - right.length);
  const value = Number(digits);
  if (/^\d+$/.test(digits) && value <= pattern.max && String(value).padStart(pattern.width, "0") === digits)
    return value;
}

function perType(rule: NumberRule) {
  return rule.template.includes(documentTypeToken) && rule.counterScope !== "shared";
}

// Issued invoices consume only the suggested slot. Purchases and standalone advances
// continue beyond the highest matching number.
function sequential(rule: NumberRule, kind: NumberedKind) {
  return rule.direction === "issued" && (perType(rule) ? kind !== "advance" : rule.kinds.some((k) => k !== "advance"));
}

function counterPeriod(rule: NumberRule, date: string) {
  return date.slice(0, rule.reset === "yearly" ? 4 : rule.reset === "monthly" ? 7 : 0);
}

function counterFor(
  rule: NumberRule, date: string, records: readonly NumberedRecord[],
  kind: NumberedKind, advanceIds: ReadonlySet<string>,
) {
  const pattern = parts(rule.template);
  requireFact(pattern, "series-template");
  const period = counterPeriod(rule, date);
  const separate = perType(rule);
  const inOrder = sequential(rule, kind);
  let next = rule.first;
  for (const row of records) {
    if (row.numberSeriesId && row.numberSeriesId !== rule.id) continue;
    const savedOn = rule.direction === "received" ? (row.receivedOn ?? row.issuedOn) : row.issuedOn;
    if (counterPeriod(rule, savedOn) !== period) continue;
    // Match historical numbers against their own type, even when they share a counter.
    const savedKind = advanceIds.has(row.id) ? "advance" : numberedKind(row.kind ?? "invoice");
    if (separate && savedKind !== kind) continue;
    // A version without a sequence is an override, even if a later template happens to match it.
    if (row.numberSeriesVersion !== undefined) {
      if (row.sequenceNumber !== undefined) next = Math.max(next, row.sequenceNumber + 1);
      continue;
    }
    const value = readCounter(pattern, row, savedOn, savedKind);
    if (value !== undefined && (inOrder ? value === next : value >= next)) next = value + 1;
  }
  return { next, pattern, records };
}

function renderCounter({ next, pattern, records }: ReturnType<typeof counterFor>, date: string, kind: NumberedKind) {
  const { before, after, width, max } = pattern;
  requireFact(next <= max, "number-series-exhausted");
  const format = (n: number) => expand(before, date, kind) + String(n).padStart(width, "0") + expand(after, date, kind);
  const number = format(next);
  const occupied = records.find((row) => row.number.toUpperCase() === number.toUpperCase())?.number;
  const upcoming = Array.from({ length: Math.min(3, max - next + 1) }, (_, i) => format(next + i));
  return { number: occupied ? "" : number, occupied, upcoming };
}

function bookCounter(book: Book, rule: NumberRule, date: string, kind: NumberedKind) {
  const advances = rule.kinds.includes("advance");
  const invoices = rule.kinds.some((k) => k !== "advance");
  const rows = rule.direction === "issued" ? issuedRecords(book) : [
    ...(book.purchases ?? []),
    ...(book.supporting ?? []).filter((r) => r.direction === "received"),
    ...(book.advances ?? []).filter((r) => r.direction === "received"),
  ];
  // Old advances and invoices can legally have the same number in separate registers.
  // Records explicitly linked to this rule continue to count even if its assignments change.
  const requests = new Set(book.advances?.map((row) => row.id));
  const relevant = advances && invoices ? rows : rows.filter((row) =>
    row.numberSeriesId === rule.id || (requests.has(row.id) ? advances : invoices));
  return counterFor(rule, date, relevant, kind, requests);
}

export function numberSeriesSnapshot(book: Book, rule: NumberRule, kind: DocumentKind, row: NumberedRecord) {
  const date = rule.direction === "received" ? (row.receivedOn ?? row.issuedOn) : row.issuedOn;
  const type = numberedKind(kind);
  const { next, pattern } = bookCounter(book, rule, date, type);
  const value = readCounter(pattern, row, date, type);
  const consumed = value !== undefined && (sequential(rule, type) ? value === next : value >= next);
  return { numberSeriesVersion: rule.version ?? 1, ...(consumed && { sequenceNumber: value }) };
}

export function pinNumberSeries(
  book: Book, series: NumberSeries, command: Command, result: NumberedRecord, previous?: NumberedRecord,
) {
  // Keep the original rule revision on edit, including retired rules. A number
  // moved across a reset is a manual override in the new period.
  if (previous && result.number === previous.number &&
      (!result.numberSeriesId || result.numberSeriesId === previous.numberSeriesId)) {
    result.numberSeriesId = previous.numberSeriesId;
    result.numberSeriesVersion = previous.numberSeriesVersion;
    const rule = series.find((item) => item.id === previous.numberSeriesId);
    const from = previous.receivedOn ?? previous.issuedOn;
    const to = result.receivedOn ?? result.issuedOn;
    if (from === to || (rule && counterPeriod(rule, from) === counterPeriod(rule, to)))
      result.sequenceNumber = previous.sequenceNumber;
    return;
  }
  const selected = validateNumberSeries(series, command);
  if (selected) Object.assign(result, numberSeriesSnapshot(book, selected.rule, selected.kind, result));
}

export function previewSeries(book: Book, rule: NumberRule, date: string, kind?: DocumentKind) {
  const valid = parseContract(NumberRule, rule);
  const type = numberedKind(kind ?? valid.kinds[0]);
  requireFact(valid.kinds.includes(type), "series-mismatch", "numberSeriesId");
  const day = parseContract(DateOnly, date);
  return renderCounter(bookCounter(book, valid, day, type), day, type);
}

// Keep the original convenience API for callers supplying an ordered list of invoice numbers.
export function nextNumber(numbers: readonly string[], prefix: string, first = 1) {
  const rule = { ...defaultSeries()[0], template: prefix + "{N:5}", first };
  const records = numbers.map((number) => ({ id: number, number, issuedOn: profile.from }));
  return renderCounter(counterFor(rule, profile.from, records, "invoice", new Set()), profile.from, "invoice").number;
}

function preview(book: Book, register: Register, input: NumberSeries, date: string = profile.from,
  kind: DocumentKind = register.endsWith("Advance") ? "advance" : "invoice") {
  const direction = register === "invoice" || register === "issuedAdvance" ? "issued" : "received";
  const rules = parseContract(NumberSeries, input, "cz.document.number");
  const [rule] = seriesFor(rules, direction, kind);
  return rule ? previewSeries(book, rule, date, kind) : { number: "", occupied: undefined, upcoming: [] };
}
export const suggestNumber = {
  id: "cz.document.number",
  sources: [law.document, law.details],
  schema: NumberSeries,
  preview,
  run(book: Book, register: Register, input: NumberSeries, date?: string, kind?: DocumentKind) {
    return preview(book, register, input, date, kind).number;
  },
} as const;
