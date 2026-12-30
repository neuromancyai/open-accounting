import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import {
  Ico,
  Dic,
  contracts,
  legislation,
  law,
  diagnostics,
  openBusiness,
  businessPeriods,
  profile,
  identifySubject,
  pointer,
  journalEntryBalance,
} from "../src/index.js";

test("Ico and Dic retain their definitions and distinguish statutory and profile constraints", () => {
  assert.equal(Ico.parse("00123456"), "00123456");
  assert.equal(Ico.safeParse("1234567").success, false);
  assert.equal(Ico.meta()?.["x-ontology"]?.constraints?.[0].kind, "profile");
  assert.equal(Dic.parse(" cz12345678 "), "CZ12345678");
  assert.equal(Dic.parse("CZ1234567890"), "CZ1234567890");
  assert.equal(Dic.safeParse("CZ12345678901").success, false);
  assert.equal(contracts.taxIdentification.schema.safeParse("CZ123").success, true);
  assert.equal(contracts.taxIdentification.schema.safeParse("DE12345678").success, false);
  const meta = Dic.meta()?.["x-ontology"];
  assert.ok(meta?.constraints);
  const [prefix, stem] = meta.constraints;
  assert.ok(prefix.kind === "law" && prefix.source === law.taxId);
  assert.ok(prefix.source.section.endsWith("2009-280#p130-1"));
  assert.ok(stem.kind === "profile" && stem.profile === profile.id);
  const json = z.toJSONSchema(Dic);
  assert.deepEqual(json["x-ontology"], meta);
  assert.equal(json.allOf?.length, 2);
  assert.deepEqual(z.toJSONSchema(openBusiness.schema)["x-ontology"], openBusiness.schema.meta()?.["x-ontology"]);
  for (const [dic, constraint] of [
    ["DE12345678", prefix],
    ["CZ123", stem],
  ] as const) {
    const result = Dic.safeParse(dic);
    assert.ok(!result.success);
    assert.deepEqual(diagnostics(result.error), [{ code: constraint.code, constraint: constraint.id, pointer: "" }]);
  }
});

test("registered inputs point to the same legal provisions as their operations", () => {
  for (const contract of Object.values(contracts)) {
    assert.ok(contract.sources.length, contract.id);
    if (!("schema" in contract)) continue;
    const { schema, id, sources } = contract;
    assert.deepEqual(legislation.get(schema), { id, sources });
    const meta = schema.meta()?.["x-ontology"];
    assert.ok(typeof meta?.definition === "string" && meta.definition.trim().length > 0, id);
    assert.deepEqual(meta.sources, sources);
    assert.equal(meta.kind, "contract");
    assert.equal(meta.id, id);
  }
});

test("simultaneous field and VAT history issues have stable public paths and identifiers", () => {
  const identity = { name: "Tester", kind: "company", ico: "12", dic: "DE11111111", registry: "x", seat: "Brno" };
  const result = identifySubject.schema.safeParse(identity);
  assert.ok(!result.success);
  const problems = diagnostics(result.error, identifySubject.id);
  assert.deepEqual(problems.map((p) => [p.pointer, p.constraint]).sort(), [
    ["/dic", "cz.dic.prefix"],
    ["/ico", "cz.ico.format"],
  ]);
  assert.ok(problems.every((p) => p.ruleId === identifySubject.id));
  const first = { from: null, regime: "accounting", vatStatus: "non-payer" };
  const history = openBusiness.schema.safeParse({
    ...identity,
    ico: "11111111",
    dic: "",
    periods: [first, { ...first, vatStatus: "payer", vatFilingPeriod: "monthly" }],
  });
  assert.ok(!history.success);
  assert.deepEqual(diagnostics(history.error), [
    { code: "invalid-period", pointer: "/periods/1/from", ruleId: businessPeriods.id },
    { code: "required-text", pointer: "/dic", ruleId: contracts.declarationRequirements.id },
  ]);
  assert.equal(pointer(["one/two", "~", 0]), "/one~1two/~0/0");
});

test("a Zod journal check reuses the balance contract", () => {
  const result = journalEntryBalance.schema.safeParse({
    accountingCurrency: "CZK",
    postings: [
      { accountId: "311", side: "debit", amountInMinorUnits: 21n },
      { accountId: "604", side: "credit", amountInMinorUnits: 20n },
    ],
  });
  assert.ok(!result.success);
  assert.deepEqual(diagnostics(result.error), [
    { code: "out-of-balance", pointer: "/postings", ruleId: journalEntryBalance.id },
  ]);
});
