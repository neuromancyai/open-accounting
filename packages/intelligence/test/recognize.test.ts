import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecognizer, RecognitionTransientError } from "../src/index.js";

const config = { OPENAI_API_KEY: "test-key" };
const file = { name: "scan.pdf", contents: Buffer.from("%PDF-1.7\n%%EOF") };
const label = { kind: "invoice" };
const invoice = { ...label, number: "FV-012", lines: [{ description: "Čaj", quantity: "3" }] };

function provider(...replies: unknown[]) {
  const requests: Request[] = [];
  const recognize = createRecognizer(config, async (url, init) => {
    requests.push(new Request(url, init));
    const data = replies.shift();
    if (data instanceof Response) return data;
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(data) } }] });
  });
  return { recognize, requests };
}

test("agreement requires two independent classifications and transcriptions of the original file", async () => {
  const { recognize, requests } = provider(label, invoice, label, invoice);
  assert.deepEqual(await recognize(file), {
    type: "successful",
    passes: [invoice, invoice],
    consensus: invoice,
    differences: [],
  });
  const bodies = await Promise.all(requests.map((request) => request.json()));
  assert.deepEqual(
    bodies.map((body) => body.response_format.json_schema.name),
    ["classification", "extraction", "classification", "extraction"],
  );
  const original = "data:application/pdf;base64," + file.contents.toString("base64");
  for (const body of bodies) {
    assert.equal(body.messages.length, 2);
    assert.equal(body.messages[1].content[0].file.file_data, original);
    assert.ok(!JSON.stringify(body).includes(invoice.number));
  }
});

test("different classifications and line cells retain both passes without picking a winner", async () => {
  const receipt = { kind: "receipt", number: invoice.number, lines: [{ description: "Čaj", quantity: "8" }] };
  const { recognize } = provider(label, invoice, { kind: receipt.kind }, receipt);
  const result = await recognize(file);
  assert.equal(result.type, "partial");
  assert.deepEqual(result.passes, [invoice, receipt]);
  assert.deepEqual(result.consensus, { number: invoice.number, lines: [{ description: "Čaj" }] });
  assert.deepEqual(
    result.differences.map(({ path, type, values }) => [path, type, values]),
    [
      ["/kind", "mismatch", ["invoice", "receipt"]],
      ["/lines/0/quantity", "mismatch", ["3", "8"]],
    ],
  );
});

test("a failed or unsupported second pass never confirms the first", async () => {
  const unavailable = provider(label, invoice, label, new Response(null, { status: 503 }));
  await assert.rejects(unavailable.recognize(file), RecognitionTransientError);
  const unsupported = provider(label, invoice, { kind: "unknown" });
  assert.deepEqual(await unsupported.recognize(file), { type: "unsupported" });
  assert.equal(unsupported.requests.length, 3);
});

test("ISDOC stays local and unsupported or unconfigured files skip both AI passes", async () => {
  const noNetwork = async () => assert.fail("Unexpected model request");
  const recognize = createRecognizer(config, noNetwork);
  const contents = Buffer.from(
    '<Invoice xmlns="http://isdoc.cz/namespace/2013"><DocumentType>1</DocumentType><ID>001</ID></Invoice>',
  );
  assert.deepEqual(await recognize({ name: "invoice.isdoc", contents }), {
    type: "isdoc",
    data: { kind: "invoice", number: "001" },
  });
  assert.deepEqual(await recognize({ ...file, name: "scan.docx" }), { type: "unsupported" });
  assert.deepEqual(await createRecognizer({}, noNetwork)(file), { type: "unconfigured" });
});
