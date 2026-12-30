# Document recognition

The package reads documents using the [ontology's transcription schema](../ontology/src/entity/recognition.ts). It has no database or UI dependency.

```ts
import { createRecognizer, compareRecognition } from "@open-accounting/intelligence";

const recognize = createRecognizer();
const result = await recognize({ name: "invoice.pdf", contents: pdfBuffer });

// Compare two existing transcriptions locally.
const comparison = compareRecognition(
  { kind: "invoice", number: "FV-01", amount: "1250" },
  { kind: "invoice", number: "FV-01", amount: "1258" },
);
// comparison.type        → "partial"
// comparison.consensus   → { kind: "invoice", number: "FV-01" }
// comparison.differences → [{ id: "/amount", path: "/amount", type: "mismatch", values: ["1250", "1258"] }]
```

## What the result means

Each AI pass independently classifies and transcribes the original. Two complete reads produce `passes`, `consensus` and `differences`. The result has `type: "successful"` when the reads agree and `type: "partial"` when a field needs review. Agreement says nothing about the correctness of a printed total or the validity of a date.

- A `mismatch` contains two different readings. A `missing` field has one reading and one `null`. Two blanks agree. Values follow pass order.
- Comparison tolerates whitespace, equivalent decimal formatting and Czech versus ISO date notation. Identifiers keep their leading zeros. Both original transcriptions remain available separately from the consensus.
- Paths such as `/lines/2/unitNet` use zero-based positions in the aligned consensus. The path doubles as a stable ID within the comparison. A missing line leaves an empty row with a difference per observed field. A partial consensus can lack a kind or line description and must be reviewed before use as an observation.

## Running recognition

`createRecognizer()` uses `OPENAI_API_KEY` and optional `DOCUMENT_AI_MODEL`. For supported PDFs, images and text, a complete comparison sends the document four times to OpenAI, once per classification and extraction in each pass. The calls share a 90-second deadline. ISDOC XML is read once locally and returns `{ type: "isdoc", data }`. Unsupported inputs and missing configuration return `unsupported` or `unconfigured`. Provider failures throw, so a failed second read cannot confirm the first.

The [Cloud worker](../cloud/src/recognition.ts) publishes both passes and their comparison in one database update. Each retry starts both passes from the original file. [Podklady](../../docs/ontology/evidence.md#document-recognition) overlays the user's corrections on the consensus.

Run the package tests from the repository root with `npx tsc -b packages/intelligence` followed by `node --test "packages/intelligence/dist/test/*.test.js"`. Provider tests use mocked responses.
