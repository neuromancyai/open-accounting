import assert from "node:assert/strict";
import { test } from "node:test";
import type { JournalEntry } from "../src/entity/journal.js";
import {
  journalEntryBalance,
  type JournalEntryBalanceResult,
} from "../src/statutes/1991-563.js";

const fixtures: readonly {
  name: string;
  entry: JournalEntry;
  expected: JournalEntryBalanceResult;
}[] = [
  {
    name: "accepts a debit split across two credit accounts",
    entry: {
      accountingCurrency: "CZK",
      postings: [
        { accountId: "receivable", side: "debit", amountInMinorUnits: 12_100n },
        { accountId: "revenue", side: "credit", amountInMinorUnits: 10_000n },
        { accountId: "output-vat", side: "credit", amountInMinorUnits: 2_100n },
      ],
    },
    expected: { ok: true, debitTotal: 12_100n, creditTotal: 12_100n },
  },
  {
    name: "reports a one-minor-unit difference at large amounts",
    entry: {
      accountingCurrency: "EUR",
      postings: [
        {
          accountId: "receivable",
          side: "debit",
          amountInMinorUnits: 10_000_000_000_000_001n,
        },
        {
          accountId: "revenue",
          side: "credit",
          amountInMinorUnits: 10_000_000_000_000_000n,
        },
      ],
    },
    expected: {
      ok: false,
      code: "out-of-balance",
      debitTotal: 10_000_000_000_000_001n,
      creditTotal: 10_000_000_000_000_000n,
    },
  },
  {
    name: "rejects an empty entry",
    entry: { accountingCurrency: "CZK", postings: [] },
    expected: {
      ok: false,
      code: "missing-posting-side",
      debitTotal: 0n,
      creditTotal: 0n,
    },
  },
  {
    name: "rejects a one-sided entry even when its amounts net to zero",
    entry: {
      accountingCurrency: "CZK",
      postings: [
        { accountId: "receivable", side: "debit", amountInMinorUnits: 500n },
        { accountId: "adjustment", side: "debit", amountInMinorUnits: -500n },
      ],
    },
    expected: {
      ok: false,
      code: "missing-posting-side",
      debitTotal: 0n,
      creditTotal: 0n,
    },
  },
  {
    name: "checks the balance of signed postings",
    entry: {
      accountingCurrency: "CZK",
      postings: [
        { accountId: "receivable", side: "debit", amountInMinorUnits: -500n },
        { accountId: "revenue", side: "credit", amountInMinorUnits: -500n },
      ],
    },
    expected: { ok: true, debitTotal: -500n, creditTotal: -500n },
  },
];

for (const fixture of fixtures) {
  test(`${journalEntryBalance.id}: ${fixture.name}`, () => {
    assert.deepEqual(journalEntryBalance.check(fixture.entry), fixture.expected);
  });
}
