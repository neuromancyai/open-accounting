import { fromBufferPromise } from "yauzl";

export type TemplateFiles = Readonly<Record<string, Uint8Array>>;
export type TemplateInput = Uint8Array | TemplateFiles;
const maxArchiveSize = 2 * 1024 * 1024;

export function valid(value: unknown): asserts value {
  if (!value) throw new Error("invalid-template");
}

const types = new Map([
  ["css", "text/css"], ["js", "text/javascript"],
  ["png", "image/png"], ["jpg", "image/jpeg"], ["jpeg", "image/jpeg"],
  ["webp", "image/webp"], ["gif", "image/gif"],
  ["woff", "font/woff"], ["woff2", "font/woff2"],
]);

export function assetMime(path: string): string | undefined {
  if (path.length > 140 || path.includes("..")) return;
  const match = /^(?:[\w-]+\/)*[\w-][\w.-]*\.([a-z0-9]+)$/i.exec(path);
  return match ? types.get(match[1].toLowerCase()) : undefined;
}

export function readTemplateName(bytes: Uint8Array | undefined): string | undefined {
  if (!bytes) return;
  const manifest: unknown = JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(bytes));
  valid(manifest && typeof manifest === "object" && "name" in manifest && typeof manifest.name === "string");
  const name = manifest.name.trim();
  valid(name.length > 0 && name.length <= 120 && !/\p{Cc}/u.test(manifest.name));
  return name;
}

// Source themes cross the same process boundary as uploads without a ZIP round trip.
export type TemplateSource = { archive: string } | { files: [string, string][] };

export function encodeSource(input: TemplateInput): TemplateSource {
  const encode = (data: Uint8Array) => Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("base64");
  if (input instanceof Uint8Array) {
    valid(input.length <= maxArchiveSize);
    return { archive: encode(input) };
  }
  const check = entryValidator(Object.keys(input).length);
  return { files: Object.entries(input).map(([name, data]) => {
    check(name, data.length);
    return [name, encode(data)];
  }) };
}

export async function decodeSource(input: TemplateSource) {
  if ("archive" in input) return readTemplateFiles(Buffer.from(input.archive, "base64"));
  return new Map(input.files.map(([name, data]) => [name, Buffer.from(data, "base64")]));
}

function entryValidator(count: number) {
  valid(count <= 32);
  const seen = new Set<string>();
  let size = 0;
  return (name: string, length: number) => {
    valid(name.length <= 140 && /^(?:[\w-]+\/)*(?:[\w.-]+)?$/.test(name) && !name.includes("..") && !seen.has(name));
    if (name.endsWith("/")) {
      valid(length === 0);
      return;
    }
    seen.add(name);
    valid(name === "template.json" || name.endsWith(".hbs") || assetMime(name));
    size += length;
    const limit = /\.(css|hbs|json)$/i.test(name) ? 65536 : 1048576;
    valid(size <= 3 * 1024 * 1024 && length <= limit);
  };
}

// Validate every entry even when loading only one asset.
async function readTemplateFiles(archive: Buffer, only?: string) {
  valid(archive.length <= maxArchiveSize);
  const zip = await fromBufferPromise(archive, { strictFileNames: true, validateEntrySizes: true });
  const files = new Map<string, Buffer>();
  try {
    const check = entryValidator(zip.entryCount);
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      valid(!entry.isEncrypted());
      check(name, entry.uncompressedSize);
      if (name.endsWith("/")) continue;
      if (only !== undefined && name !== only) continue;
      const stream = await zip.openReadStreamPromise(entry);
      const chunks: Buffer[] = [];
      let actual = 0;
      for await (const part of stream) {
        actual += part.length;
        valid(actual <= entry.uncompressedSize);
        chunks.push(part);
      }
      valid(actual === entry.uncompressedSize);
      files.set(name, Buffer.concat(chunks));
    }
  } finally {
    zip.close();
  }
  return files;
}

export async function templateAsset(input: TemplateInput, path: string): Promise<{ mime: string; bytes: Buffer } | null> {
  const mime = assetMime(path);
  if (!mime) return null;
  if (!(input instanceof Uint8Array)) {
    return Object.hasOwn(input, path) ? { mime, bytes: Buffer.from(input[path]) } : null;
  }
  try {
    const archive = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
    const bytes = (await readTemplateFiles(archive, path)).get(path);
    return bytes ? { mime, bytes } : null;
  } catch {
    return null;
  }
}
