import { test } from "node:test";
import assert from "node:assert/strict";
import { editIdentity, initialSubjects, searchTarget, suggest } from "../src/subjectDraft.js";

const name = "Eva Nová";
const { osvc, company } = initialSubjects(name);
const record = { kind: "osvc" as const, name, ico: "11111111", dic: "CZ11111111", seat: "Brno" };
const results = { total: 1, matches: [record], next: null };

test("ARES skips incomplete searches and does not send long DIČ values as IČO", () => {
  const fields = company.fields;
  assert.equal(searchTarget({ ...fields, ico: "123" }, "ico"), undefined);
  assert.equal(searchTarget({ ...fields, name: "Ev" }, "name"), undefined);
  assert.equal(searchTarget({ ...fields, dic: "CZ1234" }, "dic"), undefined);
  assert.deepEqual(searchTarget({ ...fields, dic: record.dic }, "dic"), { ico: record.ico });
  for (const dic of ["CZ123456789", "CZ1234567890"]) {
    assert.equal(searchTarget({ ...fields, dic }, "dic"), undefined);
    assert.deepEqual(searchTarget({ ...fields, name, dic }, "dic"), { name });
    assert.deepEqual(searchTarget({ ...fields, name, dic, ico: record.ico }, "dic"), { ico: record.ico });
  }
});

test("a partial name or conflicting IČO needs a choice even with only one match", () => {
  for (const draft of [editIdentity(osvc, "name", "Eva"), editIdentity(osvc, "ico", "22222222")]) {
    const next = suggest(draft, "name", results);
    assert.deepEqual(next.fields, draft.fields);
    assert.equal(next.suggestions, results);
  }
  assert.equal(suggest(osvc, "name", results).fields.ico, record.ico);
});

test("a DIČ must match the registry record before automatic fill", () => {
  const draft = editIdentity(osvc, "dic", "CZ1234567890");
  assert.deepEqual(suggest(draft, "dic", results).fields, draft.fields);
  const matches = [record, { ...record, ico: "22222222", dic: draft.fields.dic }];
  const next = suggest(draft, "dic", { matches, total: matches.length, next: null });
  assert.equal(next.fields.ico, "22222222");
  assert.equal(next.fields.dic, draft.fields.dic);
});

test("unfinished Czech words filter loaded ARES matches and never autofill an IČO", () => {
  const names = [record, { ...record, ico: "22222222", name: "Eva Novotná" }];
  const draft = suggest(editIdentity(osvc, "name", "Eva"), "name", { total: 2, next: null, matches: names });
  const partial = editIdentity(draft, "name", "eva nova");
  assert.deepEqual(partial.suggestions?.matches, [record]);
  const noExactResults = suggest(partial, "name", { total: 0, next: null, matches: [] });
  assert.equal(noExactResults.fields.ico, "");
  assert.deepEqual(noExactResults.suggestions?.matches, [record]);
  assert.deepEqual(editIdentity(noExactResults, "name", "Eva Nov").suggestions?.matches, names);
  assert.equal(editIdentity(partial, "name", "Adam").suggestions, undefined);
  assert.equal(editIdentity(partial, "name", "").nameSearch, undefined);
});

test("replacing an IČO removes stale ARES data while preserving manual edits", () => {
  const draft = suggest(editIdentity(company, "ico", record.ico), "ico", results);
  const fields = { ...draft.fields, seat: "Praha" };
  const changed = editIdentity({ ...draft, fields }, "ico", "22222222");
  assert.deepEqual(changed.fields, { ...fields, name: "", ico: "22222222", dic: "" });
  assert.equal(changed.match, undefined);
  assert.equal(draft.match, record);
  const corrected = editIdentity(draft, "dic", "");
  assert.deepEqual(corrected.fields, { ...draft.fields, dic: "" });
});
