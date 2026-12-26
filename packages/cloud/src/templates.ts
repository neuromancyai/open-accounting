import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { strToU8, zipSync } from "fflate";
import { documentRegistration, type Invoice } from "@open-accounting/ontology";

const example = `<header><div>FAKTURA</div><h1>{{number}}</h1></header>
<section><div><h2>Dodavatel</h2><strong>{{issuer.name}}</strong><br>{{issuer.seat}}<br>IČO {{issuer.ico}}{{#if issuer.dic}} · DIČ {{issuer.dic}}{{/if}}<br>{{registration}}</div>
<div><h2>Odběratel</h2><strong>{{buyer.name}}</strong><br>{{buyer.seat}}<br>{{buyer.ico}} {{buyer.dic}}</div></section>
<p>Vystaveno {{issuedOn}} · Datum plnění {{suppliedOn}} · Splatnost {{dueOn}}</p>
<p>{{#if bankAccount}}Účet {{bankAccount}} {{/if}}{{#if variableSymbol}}VS {{variableSymbol}}{{/if}}</p>
<table><thead><tr><th>Popis</th><th>Počet</th><th>Cena/MJ{{#if hasVat}} bez DPH{{/if}}</th><th>Celkem</th></tr></thead><tbody>
{{#each items}}<tr><td>{{description}}</td><td>{{quantity}}</td><td>{{unitNet}}</td><td>{{gross}}</td></tr>{{/each}}
</tbody></table>
{{#if hasVat}}<p>Základ {{net}} Kč · DPH {{rate}} % · {{vat}} Kč · Včetně DPH {{gross}} Kč</p>{{else}}<p>Bez DPH</p>{{/if}}
<footer>Celkem {{total}} Kč</footer>`;
const styles = `body{font:14px/1.6 Arial,sans-serif;color:#14284b;margin:16px;overflow-wrap:anywhere}
header,footer{background:#e8f5f4;color:#046d67;padding:16px 24px;border-radius:12px}
h1{margin:0}h2{font-size:14px;color:#046d67}section{display:flex;gap:18px;margin:20px 0}
section div{flex:1}table{width:100%;border-collapse:collapse}
th{font-size:12px}th,td{text-align:right;border-bottom:1px solid #dfe6ee;padding:10px 3px}
th:first-child,td:first-child{text-align:left}
footer{text-align:right;font-size:24px;font-weight:bold}`;
export function starterZip() {
  return zipSync({ "index.hbs": strToU8(example), "style.css": strToU8(styles) });
}

const date = (v: string) => v.split("-").reverse().join(".");
const money = (v: string) => v.replace(".", ",");
function invoiceFields(i: Invoice) {
  const fields = ({ name, seat, ico, dic }: Invoice["buyer"]) => ({ name, seat, ico: ico ?? "", dic });
  return {
    number: i.number,
    issuer: fields(i.issuer),
    buyer: fields(i.buyer),
    registration: i.issuer.registry ? documentRegistration.run(i.issuer.registry) : "",
    issuedOn: date(i.issuedOn),
    dueOn: date(i.dueOn),
    suppliedOn: date(i.suppliedOn),
    bankAccount: i.bankAccount ?? "",
    variableSymbol: i.variableSymbol ?? "",
    hasVat: i.rate !== null,
    rate: i.rate ?? "",
    net: money(i.tax.net),
    gross: money(i.tax.gross),
    vat: money(i.tax.vat),
    total: money(i.claim.original),
    items: i.items.map((r) => ({
      description: r.description,
      quantity: r.quantity,
      unitNet: money(r.unitNet),
      net: money(r.tax.net),
      vat: money(r.tax.vat),
      gross: money(r.tax.gross),
    })),
  };
}
export type PreviewFields = ReturnType<typeof invoiceFields>;
const sample: PreviewFields = {
  number: "FV-00001",
  issuer: { name: "Firma", seat: "Brno", ico: "11111111", dic: "CZ11111111" },
  buyer: { name: "Klient", seat: "Praha", ico: "", dic: "" },
  registration: "KS Brno",
  issuedOn: "01.03.2026",
  suppliedOn: "01.03.2026",
  dueOn: "15.03.2026",
  variableSymbol: "1",
  bankAccount: "",
  hasVat: true,
  rate: 21,
  net: "100,00",
  vat: "21,00",
  gross: "121,00",
  total: "121,00",
  items: [{ description: "Služba", quantity: 1, unitNet: "100,00", net: "100,00", vat: "21,00", gross: "121,00" }],
};
type Rendered = { body: string; css: string };
const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const args = [
  "--max-old-space-size=96",
  "--max-semi-space-size=4",
  "--permission",
  ...["./template-process.js", "../../package.json", "../../node_modules", "../../../../node_modules"].map(
    (p) => "--allow-fs-read=" + path(p),
  ),
  path("./template-process.js"),
];
let active = 0;
export class RendererBusy extends Error {}
export async function renderTemplate(input: Buffer, invoice?: Invoice): Promise<Rendered> {
  if (active >= 2) throw new RendererBusy();
  if (input.length > 2 * 1024 * 1024 || (invoice && invoice.items.length > 100)) throw new Error("invalid-template");
  const payload = JSON.stringify({
    archive: input.toString("base64"),
    fields: invoice ? invoiceFields(invoice) : sample,
  });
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
            if (typeof output?.body !== "string" || typeof output.css !== "string") return fail();
            resolve({ body: output.body, css: output.css });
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
