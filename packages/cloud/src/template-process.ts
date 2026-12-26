import { fromBufferPromise } from "yauzl";
import Handlebars from "handlebars";
import sanitize from "sanitize-html";
import postcss from "postcss";
import { json } from "node:stream/consumers";
import type { PreviewFields } from "./templates.js";

function valid(value: unknown): asserts value {
  if (!value) throw new Error("invalid-template");
}
const decoder = new TextDecoder("utf8", { fatal: true });
function stylesheet(source: string) {
  // Re-serialize a limited set of CSS rules without imports, URLs, nested rules or escapes.
  valid(!/[<>@\\\u0000]/.test(source) && !/(?:url|image|expression|element|paint)\s*\(/i.test(source));
  const css = postcss.parse(source);
  css.walkComments((c) => {
    c.remove();
  });
  for (const node of css.nodes) {
    valid(node.type === "rule" && /^[\w\s.,:#>*+~()-]+$/.test(node.selector));
    for (const d of node.nodes) {
      valid(d.type === "decl" && /^[a-z-]+$/i.test(d.prop) && /^[\w\s#%(),.'"\/+\-]+$/.test(d.value));
    }
  }
  return css.toString();
}
async function parseTemplate(input: Buffer) {
  const zip = await fromBufferPromise(input, { strictFileNames: true, validateEntrySizes: true });
  let size = 0;
  const files = new Map<string, Buffer>();
  try {
    valid(zip.entryCount <= 32);
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      valid(
        name.length <= 140 &&
          /^(?:[\w-]+\/)*(?:[\w.-]+)?$/.test(name) &&
          !name.includes("..") &&
          !files.has(name) &&
          !entry.isEncrypted(),
      );
      if (name.endsWith("/")) continue;
      valid(name === "index.hbs" || /\.(css|png|jpe?g|webp)$/i.test(name));
      size += entry.uncompressedSize;
      valid(size <= 3 * 1024 * 1024 && entry.uncompressedSize <= (/\.(css|hbs)$/i.test(name) ? 65536 : 1048576));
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
  const index = files.get("index.hbs");
  valid(index);
  const source = decoder.decode(index);
  valid(!/<\s*(script|style|iframe|form|object|embed|svg|meta|base)\b|\son\w+\s*=|\sstyle\s*=/i.test(source));

  valid(!source.includes("{{{") && !source.includes("{{&"));
  const engine = Handlebars.create();
  engine.unregisterHelper("log");
  engine.unregisterHelper("lookup");
  const render = engine.compile(source, {
    strict: true,
    knownHelpersOnly: true,
    knownHelpers: { log: false, lookup: false },
  });
  const css = Array.from(files)
    .filter(([key]) => /\.css$/i.test(key))
    .map(([, value]) => stylesheet(decoder.decode(value)))
    .join("\n");

  return { render, css, files };
}
function html(t: { files: Map<string, Buffer> }, body: string) {
  let imageBytes = 0;
  return sanitize(body, {
    allowedTags: [
      "article",
      "header",
      "section",
      "footer",
      "main",
      "h1",
      "h2",
      "h3",
      "h4",
      "div",
      "p",
      "small",
      "b",
      "i",
      "em",
      "span",
      "strong",
      "br",
      "hr",
      "img",
      "table",
      "thead",
      "tbody",
      "tfoot",
      "tr",
      "th",
      "td",
      "ul",
      "ol",
      "li",
    ],
    allowedAttributes: {
      "*": ["class", "id"],
      td: ["colspan", "rowspan"],
      th: ["colspan", "rowspan"],
      img: ["src", "alt", "width", "height"],
    },
    allowedSchemesByTag: { img: ["data"] },
    allowProtocolRelative: false,
    transformTags: {
      img: (tagName, attribs) => {
        const name = attribs.src?.replace(/^\.\//, "");
        const image = t.files.get(name);
        valid(image && /\.(png|jpe?g|webp)$/i.test(name));
        imageBytes += image.length;
        valid(imageBytes <= 3 * 1024 * 1024);
        const mime = /\.png$/i.test(name) ? "png" : /\.webp$/i.test(name) ? "webp" : "jpeg";
        valid(
          mime === "png"
            ? image.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
            : mime === "jpeg"
              ? image[0] === 255 && image[1] === 216
              : image.subarray(8, 12).toString() === "WEBP",
        );
        return { tagName, attribs: { ...attribs, src: "data:image/" + mime + ";base64," + image.toString("base64") } };
      },
    },
  });
}

// Run in a disposable process. The only input is the ZIP and a projection of one invoice.
const { archive, fields } = (await json(process.stdin)) as { archive: string; fields: PreviewFields };
const template = await parseTemplate(Buffer.from(archive, "base64"));
const rendered = template.render(fields, { allowProtoMethodsByDefault: false, allowProtoPropertiesByDefault: false });
valid(rendered.length <= 2_000_000);
const body = html(template, rendered);
const escaped = html({ files: new Map() }, Handlebars.escapeExpression(fields.number));
valid(body.includes(escaped) && body.includes(fields.total));
process.stdout.write(JSON.stringify({ body, css: template.css }));
