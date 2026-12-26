import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnostics } from "@open-accounting/ontology";
import { UserProfile, identityErrors, confirmedCompany } from "../src/onboarding.js";

test("profile names accept letters, diacritics and common separators without changing case", () => {
  assert.deepEqual(UserProfile.parse({ firstName: "  Anna-Marie   Věra  ", lastName: "O’Ne\u0301ill" }), {
    firstName: "Anna-Marie Věra",
    lastName: "O’Néill",
  });
  assert.ok(UserProfile.safeParse({ firstName: "Jiří", lastName: "D'Angelo" }).success);
  assert.ok(UserProfile.safeParse({ firstName: "A".repeat(80), lastName: "Nováková‑Malá" }).success);
});

test("profile errors identify missing names, invalid characters and the length limit separately", () => {
  for (const [value, code] of [
    ["", "required-text"],
    ["    ", "required-text"],
    [undefined, "required-text"],
    ["Eva2", "invalid-profile"],
    ["-", "invalid-profile"],
    ["Jan\tPavel", "invalid-profile"],
    ["Jan<>", "invalid-profile"],
    ["A".repeat(81), "profile-name-too-long"],
  ] as const) {
    const result = UserProfile.safeParse({ firstName: value, lastName: value });
    assert.ok(!result.success);
    assert.deepEqual(diagnostics(result.error), [
      { pointer: "/firstName", code },
      { pointer: "/lastName", code },
    ]);
  }
});

test("a confirmed business must match the registry, including any public DIČ", async () => {
  const fields = { kind: "osvc" as const, ico: "12345678", name: "Jana Nová", seat: "Brno", dic: "" };
  assert.deepEqual(identityErrors(fields, fields), {});
  assert.deepEqual(identityErrors(fields, { ...fields, seat: "" }), { seat: "registry-incomplete" });
  assert.deepEqual(identityErrors(fields, { ...fields, name: "" }), { name: "registry-incomplete" });
  assert.deepEqual(identityErrors(fields, { ...fields, dic: "CZ11111111" }), { dic: "registry-mismatch" });
  assert.deepEqual(identityErrors({ ...fields, dic: "CZ11111111" }, fields), { dic: "registry-incomplete" });
  assert.deepEqual(identityErrors(fields, { ...fields, inactive: true }), { ico: "inactive-subject" });
  assert.deepEqual(identityErrors(fields, { ...fields, kind: "company" }), { ico: "registry-kind" });
  assert.deepEqual(identityErrors(fields, { ...fields, kind: "unsupported" }), { ico: "unsupported-subject" });
  const company = {
    ...fields,
    periods: [{ from: "2026-01-01", vatStatus: "non-payer", regime: "undecided" }] as const,
    registry: "user-submitted text",
  };
  const result = await confirmedCompany(company, async () => fields, "");
  assert.equal(result.registry, undefined);
  await assert.rejects(
    confirmedCompany(
      company,
      async () => {
        throw new Error("offline");
      },
      "/company",
    ),
    /offline/,
  );
});
