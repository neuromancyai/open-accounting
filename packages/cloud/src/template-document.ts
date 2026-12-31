import { randomBytes } from "node:crypto";
import { renderTemplate, RendererBusy, type PreviewFields, type TemplateInput } from "@open-accounting/render";
import { renderPdf } from "@open-accounting/render/pdf";
import { HttpError } from "./http-error.js";

export async function processTemplate(...args: Parameters<typeof renderTemplate>) {
  try {
    return await renderTemplate(...args);
  } catch (e) {
    if (e instanceof RendererBusy) throw new HttpError(503, "renderer-busy");
    throw new HttpError(422, "invalid-template");
  }
}

export async function templatePage(files: TemplateInput, fields: PreviewFields, base: string, frameAncestors: string) {
  const { body } = await processTemplate(files, fields);
  const nonce = randomBytes(18).toString("base64");
  const policy = [
    "sandbox allow-scripts", "default-src 'none'", "form-action 'none'", "object-src 'none'",
    "frame-ancestors " + frameAncestors, "base-uri " + base, "script-src 'nonce-" + nonce + "' " + base,
    "style-src 'nonce-" + nonce + "' " + base, "img-src data: " + base, "font-src " + base, "worker-src 'none'",
  ].join("; ");
  const data = JSON.stringify(fields).replace(/</g, "\\u003c");
  const html = `<!doctype html><html lang="cs"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${fields.draft ? "Náhled faktury" : "Faktura"}</title><base href="${base}">
<script nonce="${nonce}">window.invoice=${data}</script>
${fields.draft ? `<style nonce="${nonce}">body:not(:has(.draft))::after { content: "NÁHLED"; position:fixed; top:43%; left:50%; transform:translateX(-50%) rotate(-32deg); color:rgba(90,90,90,.18); font:bold 27mm sans-serif; z-index:2147483647; pointer-events:none }</style>` : ""}
</head><body>${body}</body></html>`;
  return { html, policy, base, files };
}

// Draft previews and issued invoice downloads use the same offline browser and asset policy.
export async function invoicePdf(files: TemplateInput, fields: PreviewFields) {
  const page = await templatePage(files, fields, "https://invoice.invalid/", "'none'");
  try {
    return await renderPdf(page);
  } catch (error) {
    if (error instanceof RendererBusy) throw new HttpError(503, "renderer-busy");
    throw new HttpError(502, "pdf-render-failed");
  }
}
