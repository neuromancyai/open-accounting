import { randomBytes } from "node:crypto";
import { z } from "zod";
import { Amount, Invoice, minor, parseContract } from "@open-accounting/ontology";
import { assetMime, invoiceFields, RendererBusy, templateAsset } from "@open-accounting/render";
import { renderPdf } from "@open-accounting/render/pdf";
import { check, HttpError, processTemplate, subjectAccess, templateFile, type Account, type EM } from "./db.js";
import { createTemplateTokens } from "./template-assets.js";

export const assetPrefix = "/api/template-assets/";
export const previewPath = "/api/companies/:id/templates/:templateId/preview";
export const previewFormat = (path: string) =>
  /^\/api\/companies\/[^/]+\/templates\/[^/]+\/preview\.(html|pdf)$/.exec(path)?.[1];

const Preview = z.strictObject({
  invoice: Invoice,
  remaining: Amount.optional(),
  draft: z.boolean().optional(),
});

// A native form navigates the iframe. JSON requests use the same validated input.
function payload(body: unknown) {
  if (body && typeof body === "object" && "data" in body && typeof body.data === "string") {
    try {
      return JSON.parse(body.data);
    } catch {
      throw new HttpError(400, "invalid-request");
    }
  }
  return body;
}

export function createTemplatePreviews(origin: string) {
  const tokens = createTemplateTokens();

  async function render(
    em: EM, user: Account, { id: company, templateId }: { id: string; templateId: string },
    input: unknown, format: "html" | "pdf",
  ) {
    await subjectAccess(em, user, company);
    check(templateId.length <= 64, 404, "unknown-template");
    const { invoice, remaining, draft } = parseContract(Preview, payload(input));
    if (remaining) check(minor(remaining) <= minor(invoice.claim.original), 422, "invalid-request");
    const files = await templateFile(em, company, templateId);
    const fields = invoiceFields(invoice, remaining, draft);
    const { body } = await processTemplate(files, fields);

    // Chromium receives a virtual origin with no live credentials or asset tokens.
    const base = format === "pdf" ? "https://invoice.invalid/" : origin + assetPrefix + tokens.issue(company, templateId) + "/";
    const nonce = randomBytes(18).toString("base64");
    const policy = [
      "sandbox allow-scripts", "default-src 'none'", "form-action 'none'", "object-src 'none'",
      "frame-ancestors " + origin, "base-uri " + base, "script-src 'nonce-" + nonce + "' " + base,
      "style-src 'nonce-" + nonce + "' " + base, "img-src data: " + base, "font-src " + base, "worker-src 'none'",
    ].join("; ");
    const data = JSON.stringify(fields).replace(/</g, "\\u003c");
    const html = `<!doctype html><html lang="cs"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${draft ? "Náhled faktury" : "Faktura"}</title><base href="${base}">
<script nonce="${nonce}">window.invoice=${data}</script>
${draft ? `<style nonce="${nonce}">body:not(:has(.draft))::after { content: "NÁHLED"; position:fixed; top:43%; left:50%; transform:translateX(-50%) rotate(-32deg); color:rgba(90,90,90,.18); font:bold 27mm sans-serif; z-index:2147483647; pointer-events:none }</style>` : ""}
</head><body>${body}</body></html>`;
    if (format === "pdf") {
      try {
        const bytes = await renderPdf({ html, policy, base, files });
        return new Response(new Uint8Array(bytes), { headers: {
          "content-type": "application/pdf", "cache-control": "no-store",
        } });
      } catch (error) {
        if (error instanceof RendererBusy) throw new HttpError(503, "renderer-busy");
        throw new HttpError(502, "pdf-render-failed");
      }
    }
    return new Response(html, { headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": policy,
      "referrer-policy": "no-referrer",
      "cache-control": "no-store",
    } });
  }

  return {
    render,
    async asset(em: EM, token: string, path: string) {
      const grant = tokens.verify(token);
      check(grant && assetMime(path), 404, "not-found");
      const files = await templateFile(em, grant.company, grant.template);
      const asset = await templateAsset(files, path);
      check(asset, 404, "not-found");
      return new Response(new Uint8Array(asset.bytes), { headers: {
        "content-type": asset.mime,
        "access-control-allow-origin": "*",
        "x-content-type-options": "nosniff",
        "content-security-policy": "sandbox; default-src 'none'",
        "cache-control": "no-store",
      } });
    },
  };
}
