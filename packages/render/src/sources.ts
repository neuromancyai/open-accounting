import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";
import type { TemplateFiles, TemplateInput } from "./assets.js";
import { isBuiltin, type InvoiceLayout } from "./themes.js";

// Source folders are bundled into an ordinary template file tree. Only read
// directories selected by the package, never a path supplied by an upload.
function source(directory: string): Record<string, Uint8Array> {
  const root = new URL("../../themes/" + directory + "/", import.meta.url);
  const files: Record<string, Uint8Array> = {};
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[relative(fileURLToPath(root), path).replaceAll("\\", "/")] = readFileSync(path);
  }
  return files;
}

const common = source("shared");
const defaults = {
  classic: { ...common, ...source("classic") },
  modern: { ...common, ...source("modern") },
};

export function builtinTemplate(layout: InvoiceLayout): TemplateFiles {
  if (!isBuiltin(layout)) throw new Error("unknown-template");
  return defaults[layout];
}

export function templateZip(template: TemplateInput) {
  return template instanceof Uint8Array ? template : zipSync(template);
}
