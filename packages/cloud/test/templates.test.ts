import assert from "node:assert/strict";
import { test } from "node:test";
import { zipSync, strToU8 } from "fflate";
import { issue } from "@open-accounting/ontology";
import { renderTemplate, RendererBusy, starterZip } from "../src/templates.js";
const zip = (source: string, files: Record<string, Uint8Array> = {}) =>
  Buffer.from(zipSync({ "index.hbs": strToU8("{{number}} " + source + " {{total}}"), ...files }));
test("templates support escaped invoice fields, line items and local images", async () => {
  const image = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+Nl4rDQAAAABJRU5ErkJggg==",
    "base64",
  );
  const template = zip('<img src="assets/logo.png">{{buyer.name}} {{#each items}}{{description}}{{/each}}', {
    "assets/logo.png": image,
    "theme.css": strToU8("body { color: #777 }"),
  });
  const invoice = issue.run(
    {
      company: { name: "Brno", seat: "Brno", ico: "11111111", dic: "CZ11111111", registry: "KS Brno, C 1" },
      invoices: [],
      receipts: [],
    },
    {
      buyer: { name: "<b>Firma</b>", seat: "Praha", dic: "" },
      description: "Popis",
      issuedOn: "2026-03-01",
      suppliedOn: "2026-03-01",
      dueOn: "2026-03-20",
      rate: 21,
      number: "FV",
      quantity: 1,
      kind: "service",
      unitNet: "100",
    },
  );
  const output = await renderTemplate(template, invoice);
  assert.match(output.body, /data:image\/png;base64,/);
  assert.match(output.body, /&lt;b&gt;Firma/);
  assert.match(output.body, /Popis 121,00/);
  assert.match(output.css, /#777/);
});
test("reject unsafe archive paths, scripts, external references, unsupported tags and excessive expansion", async () => {
  for (const data of [
    zip("<script>alert(1)</script>"),
    zip("{{{buyer.name}}}"),
    zip("{{#each items}}"),
    zip("{{unknown}}"),
    zip('<img src="https://example.org/a.png">'),
    zip("x", { "../image.png": strToU8("not an image") }),
    zip("x", { "script.js": strToU8("") }),
    zip("x", { "theme.css": strToU8("body{background:url(https://example.org)}") }),
    zip("x", { "theme.css": new Uint8Array(65537) }),
  ])
    await assert.rejects(renderTemplate(data), { message: "invalid-template" });
});

test("admission control bounds concurrent child processes and releases capacity", async () => {
  const input = Buffer.from(starterZip());
  const first = renderTemplate(input),
    second = renderTemplate(input);
  await assert.rejects(renderTemplate(input), RendererBusy);
  const completed = await Promise.all([first, second]);
  assert.equal(completed[0].body, completed[1].body);
  assert.equal((await renderTemplate(input)).body, completed[0].body);
});
