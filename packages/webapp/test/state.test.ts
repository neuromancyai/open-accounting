import { defaultChartOfAccounts, defaultPostingDefaults, defaultPostingPresets, defaultSeries } from "@open-accounting/ontology";
import assert from "node:assert/strict";
import { test } from "node:test";
import { api, createStore } from "../src/state.js";
import { example } from "./sample.js";

import { matchRoutes } from "react-router";
import { documentId, documentPath } from "../src/paths.js";

test("document paths round-trip through the router including slashes and reserved values", () => {
  for (const number of ["26/01", "FV 2#3", "new", "NEW", "~new", ".", "..", "%2F", "Účet?/1"]) {
    const id = "invoice/" + number;
    const pathname = documentPath("/subjects/test", "invoice", id, 2);
    const matches = matchRoutes([{ path: "/subjects/:subjectId/invoices/issued/:record/postings" }], pathname);
    assert.equal(documentId("invoice", matches?.[0].params.record), id);
  }
});

test("browser workspace data is scoped by signed-in account and company and cleared at sign-out", () => {
  const store = createStore();
  const scope = { username: "alice", company: "one" };
  const read = (arg: typeof scope) => api.endpoints.workspace.select(arg)(store.getState()).data;
  store.dispatch(
    api.util.upsertQueryEntries([
      {
        endpointName: "workspace",
        arg: scope,
        value: {
          book: example(),
          contacts: [],
          files: [],
          role: "owner",
          documents: { series: defaultSeries(), layout: "classic", postingPresets: defaultPostingPresets(),
            chartOfAccounts: defaultChartOfAccounts(), postingDefaults: defaultPostingDefaults() },
        },
      },
    ]),
  );
  assert.equal(read(scope)?.book.invoices.length, 12);
  assert.equal(read({ ...scope, company: "two" }), undefined);
  assert.equal(read({ ...scope, username: "bob" }), undefined);
  store.dispatch(api.util.resetApiState());
  assert.equal(read(scope), undefined);
});
