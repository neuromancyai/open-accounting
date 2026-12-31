import Handlebars from "handlebars";
import sanitize from "sanitize-html";
import { json } from "node:stream/consumers";
import type { PreviewFields } from "./fields.js";
import { money } from "./format.js";
import { assetMime, decodeSource, type TemplateSource, readTemplateName, valid } from "./assets.js";

const decoder = new TextDecoder("utf8", { fatal: true });

// Handlebars supplies an options object after the positional arguments.
const helpers = {
  money,
  formatQuantity: (value: number) => String(value).replace(".", ","),
  eq: (a: unknown, b: unknown) => a === b,
  ne: (a: unknown, b: unknown) => a !== b,
  not: (value: unknown) => !value,
  and: (...args: unknown[]) => args.slice(0, -1).every(Boolean),
  or: (...args: unknown[]) => args.slice(0, -1).some(Boolean),
};

function compilePackage(files: Map<string, Buffer>) {
  const engine = Handlebars.create();
  engine.unregisterHelper("log");
  engine.unregisterHelper("lookup");
  engine.registerHelper(helpers);
  const knownHelpers = { log: false, lookup: false, ...Object.fromEntries(Object.keys(helpers).map(key => [key, true])) };
  let scripts = false;
  function compile(bytes: Buffer) {
    const source = decoder.decode(bytes);
    valid(!/<\s*(style|iframe|form|object|embed|svg|meta|base)\b|\son\w+\s*=|\sstyle\s*=/i.test(source));
    valid(!source.includes("{{{") && !/\{\{~?\s*&|\{\{[^{}]*\bjs[./]/.test(source));
    if (/<\s*script\b/i.test(source)) scripts = true;
    return engine.compile(source, { strict: true, knownHelpersOnly: true, knownHelpers });
  }
  const index = files.get("index.hbs");
  valid(index);
  for (const [name, bytes] of files) {
    if (name === "index.hbs" || !name.endsWith(".hbs")) continue;
    const key = name.slice(0, -4);
    valid(key && !key.endsWith("/") && key !== "__proto__");
    engine.registerPartial(key, compile(bytes));
  }
  const render = compile(index);
  // JavaScript runs only through an explicit browser script, never as a data preprocessor.
  valid(scripts || ![...files.keys()].some(name => assetMime(name) === "text/javascript"));
  return { render, scripts };
}

function html(files: Map<string, Buffer>, rendered: string, scripts: boolean) {
  const asset = (path: string, type: string) => {
    const name = path?.replace(/^\.\//, "");
    valid(name && files.has(name) && assetMime(name)?.startsWith(type));
    return name;
  };
  return sanitize(rendered, {
    // All scripts, stylesheets and images must reference files of the expected type.
    allowVulnerableTags: true,
    allowedTags: [
      "link", "script", "canvas", "figure", "figcaption", "article", "header", "section", "footer", "main",
      "h1", "h2", "h3", "h4", "div", "p", "small", "b", "i", "em", "span", "strong", "br", "hr", "img",
      "table", "thead", "tbody", "tfoot", "tr", "th", "td", "ul", "ol", "li",
    ],
    allowedAttributes: {
      "*": ["class", "id", "hidden"],
      canvas: ["width", "height"],
      script: ["src", "type", "defer"],
      link: ["rel", "href", "media"],
      td: ["colspan", "rowspan"],
      th: ["colspan", "rowspan"],
      img: ["src", "alt", "width", "height"],
    },
    allowedSchemes: [],
    allowProtocolRelative: false,
    transformTags: {
      script: (tagName, attrs) => {
        valid(!attrs.type || attrs.type === "module" || attrs.type === "text/javascript");
        return { tagName, attribs: { ...attrs, src: asset(attrs.src, "text/javascript") } };
      },
      link: (tagName, attrs) => {
        valid(attrs.rel?.trim().toLowerCase() === "stylesheet");
        return { tagName, attribs: { ...attrs, href: asset(attrs.href, "text/css") } };
      },
      img: (tagName, attrs) => {
        if (scripts && !attrs.src) return { tagName, attribs: attrs };
        return { tagName, attribs: { ...attrs, src: asset(attrs.src, "image/") } };
      },
    },
  });
}

// Only the template and projected invoice fields enter this disposable process.
const { source, fields } = (await json(process.stdin)) as { source: TemplateSource; fields: PreviewFields };
const files = await decodeSource(source);
const templateName = readTemplateName(files.get("template.json"));
const { render, scripts } = compilePackage(files);
const rendered = render(fields, { allowProtoMethodsByDefault: false, allowProtoPropertiesByDefault: false });
valid(rendered.length <= 2_000_000);
const body = html(files, rendered, scripts);
const escaped = sanitize(Handlebars.escapeExpression(fields.number), { allowedTags: [] });
valid(body.includes(escaped) && (body.includes(fields.total) || body.includes(money(fields.total))));
process.stdout.write(JSON.stringify({ body, templateName }));
