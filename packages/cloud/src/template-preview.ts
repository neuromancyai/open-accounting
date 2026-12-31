import { z } from "zod";
import { Amount, Invoice, minor, parseContract } from "@open-accounting/ontology";
import { assetMime, invoiceFields, templateAsset } from "@open-accounting/render";
import { check, HttpError, subjectAccess, templateFile, type Account, type EM } from "./db.js";
import { invoicePdf, templatePage } from "./template-document.js";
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
    if (format === "pdf") {
      const bytes = await invoicePdf(files, fields);
      return new Response(new Uint8Array(bytes), { headers: {
        "content-type": "application/pdf", "cache-control": "no-store",
      } });
    }
    const base = origin + assetPrefix + tokens.issue(company, templateId) + "/";
    const { html, policy } = await templatePage(files, fields, base, origin);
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
