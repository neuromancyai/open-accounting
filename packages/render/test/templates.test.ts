import assert from "node:assert/strict";
import { test } from "node:test";
import { zipSync, strToU8 } from "fflate";
import { issue } from "@open-accounting/ontology";
import { builtinTemplate, invoiceFields, renderTemplate, RendererBusy, templateZip } from "../src/index.js";
const zip = (source: string, files: Record<string, Uint8Array> = {}) =>
  Buffer.from(zipSync({ "index.hbs": strToU8("{{number}} " + source + " {{total}}"), ...files }));
test("templates support escaped invoice fields, line items and local images", async () => {
  const image = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+Nl4rDQAAAABJRU5ErkJggg==",
    "base64",
  );
  const template = zip('<link href="theme.css" rel="stylesheet"><img src="assets/logo.png">{{buyer.name}} {{#each items}}{{description}}{{/each}}', {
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
  const output = await renderTemplate(template, invoiceFields(invoice));
  assert.match(output.body, /src="assets\/logo\.png"/);
  assert.match(output.body, /&lt;b&gt;Firma/);
  assert.match(output.body, /Popis 121,00/);
  assert.match(output.body, /href="theme\.css"/);
});
test("invoice partials choose ZIP stylesheets in rendered order", async () => {
  const template = zip('{{#if (and (eq documentType "invoice") (eq direction "issued"))}}{{> documents/invoice}}{{/if}}', {
    "documents/invoice.hbs": strToU8('<link rel="stylesheet" href="styles/base.css">{{> party buyer}}'),
    "party.hbs": strToU8('<link rel="stylesheet" href="theme.css">{{name}}'),
    "theme.css": strToU8("body{color:red}"),
    "styles/base.css": strToU8("body{color:blue}"),
    "unused.css": strToU8("body{color:green}"),
  });
  const { body } = await renderTemplate(template);
  assert.match(body, /Klient/);
  assert.match(body, /href="styles\/base\.css".*href="theme\.css"/s);
  assert.doesNotMatch(body, /unused\.css/);
});
test("browser templates keep local scripts and empty QR image targets", async () => {
  const { body } = await renderTemplate(templateZip(builtinTemplate("modern")));
  assert.match(body, /<script[^>]+src="payment\.js"/);
  assert.match(body, /<img[^>]+alt="QR Platba"/);
});
test("reject unsafe archive paths, legacy scripts, external references, unsupported tags and excessive expansion", async () => {
  for (const data of [
    zip("<script>alert(1)</script>"),
    zip("{{{buyer.name}}}"),
    zip("{{#each items}}"),
    zip("{{unknown}}"),
    zip('<img src="https://example.org/a.png">'),
    zip("x", { "../image.png": strToU8("not an image") }),
    zip("x", { "script.js": strToU8("") }),
    zip("x", { "index.js": strToU8("function prepare() {}") }),
    zip('{{js.prepared}}<script src="index.js"></script>', { "index.js": strToU8("") }),
    zip('<script src="https://example.org/code.js"></script>'),
    zip('<link rel="stylesheet" href="missing.css">'),
    zip("x", { "theme.css": new Uint8Array(65537) }),
  ])
    await assert.rejects(renderTemplate(data), { message: "invalid-template" });
});

test("admission control bounds concurrent child processes and releases capacity", async () => {
  const input = zip("Invoice");
  const first = renderTemplate(input),
    second = renderTemplate(input);
  await assert.rejects(renderTemplate(input), RendererBusy);
  const completed = await Promise.all([first, second]);
  assert.equal(completed[0].body, completed[1].body);
  assert.equal((await renderTemplate(input)).body, completed[0].body);
});
