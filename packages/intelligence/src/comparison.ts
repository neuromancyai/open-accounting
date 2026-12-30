import { RecognitionData } from "@open-accounting/ontology";

type Line = NonNullable<RecognitionData["lines"]>[number];

export type RecognitionDifference = {
  id: string;
  path: string;
  type: "mismatch" | "missing";
  values: [string | null, string | null];
};

// Even the document kind or a required line description may be disputed.
export type RecognitionConsensus = Partial<Omit<RecognitionData, "lines">> & { lines?: Partial<Line>[] };
export type RecognitionResult = { passes: [RecognitionData, RecognitionData] } & (
  | { type: "successful"; consensus: RecognitionData; differences: [] }
  | { type: "partial"; consensus: RecognitionConsensus; differences: RecognitionDifference[] }
);

const headerFields = RecognitionData.omit({ lines: true }).keyof().options;
const lineFields = RecognitionData.shape.lines.unwrap().element.keyof().options;
const decimals = new Set(["amount", "subtotal", "freight", "tax", "quantity", "unitNet", "rate"]);
const dates = new Set(["date", "taxableOn", "dueOn"]);

// Compare printed forms only. Never calculate, validate the date, or coerce identifiers to numbers.
function comparable(field: string, raw?: string) {
  const text = raw?.trim().replace(/\s+/g, " ");
  if (!text) return null;
  if (decimals.has(field)) {
    const match = /^(-?)(\d+|\d{1,3}(?: \d{3})+)(?:[.,](\d+))?$/.exec(text);
    if (match) {
      const whole = match[2].replaceAll(" ", "").replace(/^0+(?=\d)/, "");
      const fraction = match[3]?.replace(/0+$/, "");
      return match[1] + whole + (fraction ? "." + fraction : "");
    }
  }
  if (dates.has(field)) {
    const date = /^(\d{1,2})\. *(\d{1,2})\. *(\d{4})$/.exec(text);
    if (date) return [date[3], date[2].padStart(2, "0"), date[1].padStart(2, "0")].join("-");
  }
  return text;
}

// Order-preserving edit distance. An omitted row should not shift all subsequent comparisons.
// Prefer exact rows, then matching codes or descriptions, then a substitution over two gaps.
function align(a: Line[], b: Line[]) {
  const gap = 2;
  const cost = Array.from({ length: a.length + 1 }, () => Array<number>(b.length + 1));
  const pairs: [Line | undefined, Line | undefined][] = [];
  function distance(left: Line, right: Line) {
    const same = (key: keyof Line) => comparable(key, left[key]) === comparable(key, right[key]);
    if (lineFields.every(same)) return 0;
    if (same("description") || (left.productCode?.trim() && same("productCode"))) return 1;
    return 3;
  }
  for (let i = a.length; i >= 0; i--) {
    for (let j = b.length; j >= 0; j--) {
      if (i === a.length) cost[i][j] = (b.length - j) * gap;
      else if (j === b.length) cost[i][j] = (a.length - i) * gap;
      else {
        cost[i][j] = Math.min(
          distance(a[i], b[j]) + cost[i + 1][j + 1],
          gap + cost[i + 1][j],
          gap + cost[i][j + 1],
        );
      }
    }
  }
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && cost[i][j] === distance(a[i], b[j]) + cost[i + 1][j + 1]) {
      pairs.push([a[i++], b[j++]]);
    } else if (i < a.length && cost[i][j] === gap + cost[i + 1][j]) {
      pairs.push([a[i++], undefined]);
    } else {
      pairs.push([undefined, b[j++]]);
    }
  }
  return pairs;
}

/** Paths identify fields in the aligned consensus. Each path is unique within this pair of reads. */
export function compareRecognition(first: RecognitionData, second: RecognitionData): RecognitionResult {
  const passes: RecognitionResult["passes"] = [RecognitionData.parse(first), RecognitionData.parse(second)];
  const [{ lines: a = [], ...left }, { lines: b = [], ...right }] = passes;
  const differences: RecognitionDifference[] = [];

  function compareFields(
    keys: readonly string[],
    first: Record<string, string | undefined> | undefined,
    second: Record<string, string | undefined> | undefined,
    prefix: string,
  ) {
    const agreed: Record<string, string> = {};
    for (const key of keys) {
      const x = first?.[key];
      const y = second?.[key];
      const one = comparable(key, x);
      const two = comparable(key, y);
      if (one === two) {
        if (one !== null) agreed[key] = x && x === y ? x : one;
        continue;
      }
      const path = prefix + "/" + key;
      differences.push({
        id: path,
        path,
        type: one === null || two === null ? "missing" : "mismatch",
        values: [x?.trim() ? x : null, y?.trim() ? y : null],
      });
    }
    return agreed;
  }

  const consensus: RecognitionConsensus = compareFields(headerFields, left, right, "");
  if (a.length || b.length) {
    consensus.lines = align(a, b).map(([x, y], i) => compareFields(lineFields, x, y, "/lines/" + i));
  }
  return differences.length
    ? { type: "partial", passes, consensus, differences }
    : { type: "successful", passes, consensus: RecognitionData.parse(consensus), differences: [] };
}
