import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

type TemplateScope = { company: string; template: string };
const lifetime = 5 * 60 * 1000;

export function createTemplateTokens(key: Buffer = randomBytes(32)) {
  const sign = (body: string) => createHmac("sha256", key).update(body).digest("base64url");
  return {
    issue(company: string, template: string) {
      const expires = Date.now() + lifetime;
      const nonce = randomBytes(12).toString("base64url");
      const body = Buffer.from(JSON.stringify({ company, template, expires, nonce })).toString("base64url");
      return body + "." + sign(body);
    },
    verify(token: string): TemplateScope | null {
      if (token.length > 1024) return null;
      const parts = /^([\w-]+)\.([\w-]{43})$/.exec(token);
      if (!parts || !timingSafeEqual(Buffer.from(parts[2]), Buffer.from(sign(parts[1])))) return null;
      try {
        const { company, template, expires } = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
        if (typeof company !== "string" || typeof template !== "string") return null;
        if (!Number.isSafeInteger(expires) || expires <= Date.now()) return null;
        return { company, template };
      } catch {
        return null;
      }
    },
  };
}
