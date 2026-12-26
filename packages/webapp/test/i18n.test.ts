import assert from "node:assert/strict";
import { test } from "node:test";
import { ContractError, Dic, Ico, contracts, diagnosticCodes } from "@open-accounting/ontology";
import { formatDefinition, formatDiagnostic } from "../src/i18n/index.js";
import { errorText, validationText } from "../src/messages.js";

test("each ontology diagnostic has a Czech and English field message", () => {
  for (const code of diagnosticCodes) {
    for (const locale of ["cs", "en"] as const) {
      const message = formatDiagnostic(code, locale);
      assert.ok(message.trim(), code);
      assert.doesNotMatch(message, /\.\s*$/);
      assert.equal(formatDiagnostic({ code }, locale), message);
    }
    assert.equal(validationText(code), formatDiagnostic(code, "cs"));
  }
});

test("local contracts and Cloud problems use the same messages without server text", () => {
  const issues = [
    { code: "required-text", pointer: "/profile/firstName" },
    { code: "required-text", pointer: "/profile/lastName" },
    { code: "invalid-dic-prefix", pointer: "/company/dic", constraint: "cz.dic.prefix" },
  ] as const;
  const expected = "Pole je povinné · Začněte CZ";
  assert.equal(errorText(new ContractError("required-text", undefined, [...issues])), expected);
  assert.equal(errorText({ data: { error: "required-text", errors: issues } }), expected);
  assert.equal(errorText({ data: { error: "required-text" } }), "Pole je povinné");
  assert.equal(errorText({ data: { error: "ares-not-found" } }), "IČO nenalezeno v ARES");
  assert.equal(validationText("unexpected"), formatDiagnostic("invalid-request"));
});

test("entity and contract definitions use stable IDs for translations", () => {
  const schemas = [Ico, Dic, ...Object.values(contracts).flatMap((c) => ("schema" in c ? [c.schema] : []))];
  for (const schema of schemas) {
    const meta = schema.meta()?.["x-ontology"];
    assert.ok(meta);
    assert.equal(formatDefinition(meta), meta.definition);
    assert.notEqual(formatDefinition(meta, "en"), meta.definition, meta.id);
  }
  const dic = Dic.meta()!["x-ontology"]!;
  assert.equal(formatDefinition(dic, "en"), "Czech tax identification number");
  assert.equal(formatDefinition({ ...dic, id: "future" }, "en"), dic.definition);
});
