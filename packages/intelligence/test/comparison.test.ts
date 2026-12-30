import assert from "node:assert/strict";
import test from "node:test";
import { compareRecognition } from "../src/index.js";

const invoice = { kind: "invoice" } as const;
const pin = { description: "Pin", quantity: "3" };
const bolt = { description: "Bolt", quantity: "4" };

test("agreement transcribes even an impossible date or a contradictory total", () => {
  const data = { ...invoice, date: "2026-02-31", amount: "1.00", tax: "99", lines: [pin] };
  const result = compareRecognition(data, data);
  assert.equal(result.type, "successful");
  assert.deepEqual(result.consensus, data);
  assert.deepEqual(result.differences, []);
  result.consensus.lines![0].description = "Edited";
  assert.equal(data.lines[0].description, "Pin");
  assert.deepEqual(result.passes, [data, data]);
});

test("compare formatting without losing either original or rounding decimal strings", () => {
  const first = { ...invoice, amount: "1 250,00", date: "1. 3. 2026", sellerName: " ABC   s.r.o. " };
  const second = { ...invoice, amount: "1250", date: "2026-03-01", sellerName: "ABC s.r.o." };
  const result = compareRecognition(first, second);
  assert.equal(result.type, "successful");
  assert.deepEqual(result.passes, [first, second]);
  assert.deepEqual(result.consensus, second);
  assert.deepEqual(compareRecognition(second, first).consensus, result.consensus);
  const precise = compareRecognition(
    { ...invoice, amount: "9007199254740993.00" },
    { ...invoice, amount: "9007199254740993.01" },
  );
  assert.equal(precise.type, "partial");
});

test("missing and mismatched fields have stable paths, original values and no automatic winner", () => {
  const a = { ...invoice, variableSymbol: "001", number: "A", note: " ", lines: [{ ...pin, unitNet: "1.50" }] };
  const b = { ...invoice, variableSymbol: "1", buyer: "00001234", lines: [{ ...pin, unitNet: "1.60" }] };
  const result = compareRecognition(a, b);
  assert.equal(result.type, "partial");
  assert.deepEqual(result.consensus, { ...invoice, lines: [pin] });
  assert.deepEqual(
    result.differences.map(({ path, type, values }) => [path, type, values]),
    [
      ["/number", "missing", ["A", null]],
      ["/buyer", "missing", [null, "00001234"]],
      ["/variableSymbol", "mismatch", ["001", "1"]],
      ["/lines/0/unitNet", "mismatch", ["1.50", "1.60"]],
    ],
  );
  const ids = result.differences.map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(compareRecognition(a, b).differences, result.differences);
});

test("an omitted row keeps later positions aligned even with repeated descriptions", () => {
  const another = { ...pin, quantity: "4" };
  const a = { ...invoice, lines: [pin, another, bolt] };
  const b = { ...invoice, lines: [another, { ...bolt, quantity: "5" }] };
  const result = compareRecognition(a, b);
  assert.deepEqual(result.consensus.lines, [{}, another, { description: "Bolt" }]);
  assert.deepEqual(
    result.differences.map(({ path, type, values }) => [path, type, values]),
    [
      ["/lines/0/description", "missing", ["Pin", null]],
      ["/lines/0/quantity", "missing", ["3", null]],
      ["/lines/2/quantity", "mismatch", ["4", "5"]],
    ],
  );
  const reverse = compareRecognition(b, a);
  assert.deepEqual(reverse.consensus, result.consensus);
  assert.deepEqual(reverse.differences[0].values, [null, "Pin"]);
});

test("a missing middle row or disputed required description leaves a reviewable gap", () => {
  const a = { ...invoice, lines: [pin, bolt, { description: "Blue", productCode: "008" }] };
  const b = { ...invoice, lines: [pin, { description: "Bleu", productCode: "008" }] };
  const result = compareRecognition(a, b);
  assert.deepEqual(result.consensus.lines, [pin, {}, { productCode: "008" }]);
  assert.deepEqual(result.differences.map((d) => d.path), [
    "/lines/1/description",
    "/lines/1/quantity",
    "/lines/2/description",
  ]);
  assert.equal(compareRecognition(invoice, { ...invoice, lines: [] }).type, "successful");
  assert.equal(compareRecognition(invoice, a).type, "partial");
});
