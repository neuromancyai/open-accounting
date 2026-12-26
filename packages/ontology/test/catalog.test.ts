import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { catalog, contracts, ontology } from "../src/index.js";
import { document, renderCatalog } from "./catalog.js";

test("coverage cannot be claimed without a registered contract, or drift from the catalog", () => {
  const ids = new Set<string>();
  for (const p of catalog.provisions) {
    const id = p.id + p.provision;
    assert.ok(!ids.has(id), id);
    ids.add(id);
    assert.equal(p.implementations.length > 0, p.status !== "planned", id);
    if (p.status === "partial") assert.ok(p.gap, id);
    for (const { symbol, module } of p.implementations) {
      const file = readFileSync(new URL("../../src/" + module, import.meta.url), "utf8");
      assert.ok(file.includes("export const " + symbol + " ="), symbol);
      assert.ok(contracts[symbol].sources.some((s) => s.id === p.id && s.provision === p.provision));
    }
  }
  for (const rule of ontology.rules)
    for (const source of rule.sources) {
      assert.ok(
        catalog.provisions.some(
          (p) =>
            p.id === source.id && p.provision === source.provision && p.implementations.some((i) => i.id === rule.id),
        ),
      );
    }
  assert.equal(readFileSync(document, "utf8").replaceAll("\r\n", "\n"), renderCatalog(), "Run npm run catalog");
});

test("statutory headings stay separate from the scope of the software", () => {
  const { document, simple, taxId } = Object.fromEntries(catalog.provisions.map((p) => [p.key, p]));
  assert.equal(document.heading, "Účetní doklady");
  assert.notEqual(document.scope, document.heading);
  assert.equal(taxId.heading, "Daňové identifikační číslo");
  assert.equal(simple.heading, null);
  assert.match(simple.scope, /jednoduchého účetnictví/);
});

test("legal dates belong to the instrument and versions only to implemented coverage", () => {
  const ids = new Set(catalog.instruments.map((i) => i.id));
  assert.equal(ids.size, catalog.instruments.length);
  assert.deepEqual(ids, new Set([...catalog.provisions, ...catalog.inventory].map((p) => p.id)));
  for (const i of catalog.instruments) {
    for (const d of [i.validFrom, i.effectiveFrom]) {
      assert.equal(new Date(d).toISOString().slice(0, 10), d, i.act);
    }
    assert.ok(i.validFrom <= i.effectiveFrom, i.act);
    assert.ok(i.consolidated.endsWith("/" + i.id));
    const versions: string[] = [];
    for (const p of catalog.provisions.filter((p) => p.id === i.id)) {
      assert.equal(p.validFrom, i.validFrom);
      assert.equal(p.effectiveFrom, i.effectiveFrom);
      if (!p.implementations.length) assert.equal(p.supportedSince, null, p.key);
      else {
        assert.ok(p.supportedSince, p.key);
        assert.match(p.supportedSince, /^\d+\.\d+\.\d+$/);
        versions.push(p.supportedSince);
      }
    }
    assert.equal(
      i.supportedSince,
      versions.sort((a, b) => a.localeCompare(b, "en", { numeric: true }))[0] ?? null,
      i.act,
    );
  }
  assert.equal(catalog.provisions.find((p) => p.key === "calculation")?.supportedSince, "0.1.0");
});
