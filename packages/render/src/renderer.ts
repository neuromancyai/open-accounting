import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { encodeSource, type TemplateInput } from "./assets.js";
import { sample, type PreviewFields } from "./fields.js";

export type Rendered = { body: string; templateName?: string };
const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const args = [
  "--max-old-space-size=96",
  "--max-semi-space-size=4",
  "--permission",
  ...["./template-process.js", "./assets.js", "./format.js", "../../package.json", "../../node_modules", "../../../../node_modules"].map(
    (p) => "--allow-fs-read=" + path(p),
  ),
  path("./template-process.js"),
];
let active = 0;
export class RendererBusy extends Error {}
export async function renderTemplate(
  input: TemplateInput,
  fields: PreviewFields = sample,
): Promise<Rendered> {
  if (active >= 2) throw new RendererBusy();
  if (input instanceof Uint8Array && fields.items.length > 100) throw new Error("invalid-template");
  const payload = JSON.stringify({ source: encodeSource(input), fields });
  active++;
  try {
    return await new Promise<Rendered>((resolve, reject) => {
      const fail = () => reject(new Error("invalid-template"));
      const child = execFile(
        process.execPath,
        args,
        {
          encoding: "utf8",
          env: { NODE_ENV: "production" },
          windowsHide: true,
          timeout: 4000,
          killSignal: "SIGKILL",
          maxBuffer: 8 * 1024 * 1024,
        },
        (err, stdout) => {
          if (err) return fail();
          try {
            const output = JSON.parse(stdout);
            if (typeof output?.body !== "string") return fail();
            resolve({
              body: output.body,
              ...(typeof output.templateName === "string" && { templateName: output.templateName }),
            });
          } catch {
            fail();
          }
        },
      );
      // A short-lived child can exit before it has consumed the entire input.
      child.stdin?.on("error", () => {}).end(payload);
    });
  } finally {
    active--;
  }
}
