import assert from "node:assert/strict";
import test from "node:test";
import { EvidenceAction, Observation, RecognitionData, recognitionObservation } from "../src/index.js";

test("legacy VAT-like observations are separated from IČOs without rewriting the machine result", () => {
  const source = RecognitionData.parse({
    kind: "order-confirmation",
    number: "CONF-12",
    seller: "DE123456789",
    issuer: "DE 123 456 789",
    buyer: "CZ00112233",
    recipient: "CZ00112233",
    date: "2026-03-17",
    note: "Original",
    lines: [{ description: "Pin", quantity: "3" }],
  });
  const original = structuredClone(source);
  const observation = recognitionObservation(source);
  assert.deepEqual(observation, {
    kind: "order-confirmation",
    number: "CONF-12",
    sellerVatId: "DE123456789",
    issuerVatId: "DE 123 456 789",
    buyerVatId: "CZ00112233",
    recipientVatId: "CZ00112233",
    date: "2026-03-17",
    note: "Original",
    lines: [{ description: "Pin", quantity: "3" }],
  });
  observation.lines![0].description = "Corrected";
  assert.deepEqual(source, original);
});

test("explicit VAT IDs and independently observed IČOs take precedence over legacy guesses", () => {
  assert.deepEqual(
    recognitionObservation({
      kind: "invoice",
      seller: "00112233",
      sellerVatId: "CZ00112233",
      buyer: "CZ98765432",
      buyerVatId: "CZ11223344",
      recipient: "unreadable",
    }),
    {
      kind: "invoice",
      seller: "00112233",
      sellerVatId: "CZ00112233",
      buyerVatId: "CZ11223344",
      recipient: "unreadable",
    },
  );
});

test("an order confirmation can retain its structured transcription when a user changes one field", () => {
  const data = RecognitionData.parse({
    kind: "order-confirmation",
    number: "SO-15",
    sellerName: "Example GmbH",
    sellerVatId: "DE123456789",
    buyerName: "Test s.r.o.",
    buyerVatId: "CZ00112233",
    orderReference: "PO-94",
    customerCode: "00119",
    shippingAddress: "Example 1, Prague",
    paymentTerms: "Net 30",
    deliveryTerms: "FCA",
    shippingMethod: "Ground",
    weight: "2.5 kg",
    subtotal: "82.00",
    freight: "3.00",
    tax: "0.00",
    amount: "85.00",
    currency: "EUR",
    lines: Array.from({ length: 41 }, (_, i) => ({
      productCode: "SKU-" + i,
      description: "Pin",
      quantity: "2",
      unit: "pcs",
      unitNet: "1.00",
      rate: "0",
      amount: "2.00",
    })),
  });
  const corrected = { ...recognitionObservation(data), number: "SO-16" };
  const revision = {
    type: "revise",
    document: "00000000-0000-4000-8000-000000000001",
    data: corrected,
    files: [],
  };
  assert.deepEqual(EvidenceAction.parse(revision), { ...revision, data: { ...data, number: "SO-16" } });
  assert.equal(data.number, "SO-15");
  assert.ok(Observation.safeParse({ ...data, lines: Array(100).fill(data.lines![0]) }).success);
  assert.ok(!Observation.safeParse({ ...data, lines: Array(101).fill(data.lines![0]) }).success);
  assert.ok(!Observation.safeParse({ ...data, lines: [{ description: "Pin", extra: true }] }).success);
  assert.deepEqual(Observation.parse({ kind: "unknown" }), { kind: "unknown" });
});
