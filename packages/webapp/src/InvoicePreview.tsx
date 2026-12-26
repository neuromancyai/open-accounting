import { TemplateSelect, TemplatePreview } from "./DocumentFiles.js";
import { useOutletContext } from "react-router";
import type { Context } from "./Workspace.js";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  Tooltip,
  ToggleButton,
  ToggleButtonGroup,
} from "@mui/material";
import { styled } from "@mui/material/styles";
import Preview from "@mui/icons-material/VisibilityOutlined";
import Close from "@mui/icons-material/Close";
import { documentRegistration, type Invoice } from "@open-accounting/ontology";
import type { DocumentSettings } from "@open-accounting/cloud";
import { date, money } from "./display.js";
import { border } from "./theme.js";

export type InvoiceLayout = DocumentSettings["layout"];
export function LayoutChoice({ layout, choose }: { layout: InvoiceLayout; choose: (layout: InvoiceLayout) => void }) {
  return (
    <ToggleButtonGroup
      size="small"
      color="primary"
      exclusive
      value={layout}
      aria-label="Vzhled faktury"
      onChange={(_, value) => {
        if (value) choose(value);
      }}
    >
      <ToggleButton value="classic">Klasický</ToggleButton>
      <ToggleButton value="modern">Moderní</ToggleButton>
    </ToggleButtonGroup>
  );
}

const PreviewHeader = styled(DialogTitle)({
  display: "flex",
  alignItems: "center",
  gap: 12,
  flexWrap: "wrap",
  fontSize: 17,
  "& strong": { marginRight: "auto" },
  "@media(max-width:600px)": { padding: 12, gap: 6, "& .MuiToggleButtonGroup-root": { order: 3, width: "100%" } },
});
const Sheet = styled("article")({
  background: "white",
  color: "#192237",
  fontSize: 13,
  overflowWrap: "anywhere",
  "& header, & footer": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 12,
    padding: "18px 0",
    fontWeight: 650,
    fontSize: 21,
    borderBottom: "2px solid currentColor",
  },
  "& section": { display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 22, padding: "24px 0" },
  "& small": { fontSize: 11.5, color: "#61718b", display: "block", marginBottom: 4 },
  "& section strong": { display: "block", fontSize: 15 },
  "& .dates": {
    display: "flex",
    flexWrap: "wrap",
    gap: 16,
    justifyContent: "space-between",
    padding: "14px 0",
    borderTop: border,
  },
  "& table": { width: "100%", borderCollapse: "collapse", fontSize: 13 },
  "& th, & td": { padding: "10px 6px", textAlign: "right", borderBottom: border },
  "& th:first-of-type, & td:first-of-type": { textAlign: "left", paddingLeft: 0 },
  "& .amounts": { textAlign: "right", lineHeight: 2, padding: "16px 0" },
  "& footer": { borderTop: border, borderBottom: 0, fontSize: 18 },
  "&.modern header": { background: "#262454", color: "white", border: 0, borderRadius: 10, padding: 22 },
  "&.modern header span": { color: "#c8c6ff" },
  "&.modern .dates": { background: "#f2f2ff", border: 0, borderRadius: 8, padding: 16, marginBottom: 16 },
  "&.modern footer": { color: "#5145d3", fontSize: 22 },
  "@media(max-width:550px)": {
    "& section": { gridTemplateColumns: "1fr", gap: 12 },
    "& table, & tbody": { display: "block" },
    "& thead": { position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" },
    "& tbody tr": {
      display: "grid",
      gridTemplateColumns: "repeat(2,minmax(0,1fr))",
      borderBottom: border,
      padding: "10px 0",
      gap: 6,
    },
    "& td": { border: 0, padding: 0 },
    "& td:first-of-type": { gridColumn: "1/-1", fontWeight: 650 },
    "& td:nth-of-type(2)": { textAlign: "left" },
    "& td:nth-of-type(4)": { gridColumn: "1/-1", fontWeight: 600 },
    "& td[data-label]::before": {
      content: "attr(data-label)",
      display: "block",
      fontSize: 11.5,
      color: "#61718b",
      fontWeight: 400,
    },
    "& .amounts": { padding: "10px 0" },
  },
});
export function InvoiceSheet({ invoice: i, layout: chosen }: { invoice: Invoice; layout: InvoiceLayout }) {
  return (
    <Sheet className={chosen} data-layout={chosen}>
      <header>
        {i.rate === null ? "Faktura" : "Faktura · daňový doklad"}
        <span>{i.number}</span>
      </header>
      <section>
        <div>
          <small>Dodavatel</small>
          <strong>{i.issuer.name}</strong>
          {i.issuer.seat}
          <div>
            IČO {i.issuer.ico}
            {i.issuer.dic && " · DIČ " + i.issuer.dic}
          </div>
          {i.issuer.registry && documentRegistration.run(i.issuer.registry)}
        </div>
        <div>
          <small>Odběratel</small>
          <strong>{i.buyer.name}</strong>
          {i.buyer.seat}
          {i.buyer.ico && <div>IČO {i.buyer.ico}</div>}
          <div>{i.buyer.dic && "DIČ " + i.buyer.dic}</div>
        </div>
      </section>
      <div className="dates">
        <div>
          <small>Vystaveno</small>
          {date(i.issuedOn)}
        </div>
        <div>
          <small>{i.rate === null ? "Datum plnění" : "Zdanitelné plnění"}</small>
          {date(i.suppliedOn)}
        </div>
        <div>
          <small>Splatnost</small>
          <b>{date(i.dueOn)}</b>
        </div>
      </div>
      {(i.variableSymbol || i.bankAccount) && (
        <p>
          {i.variableSymbol && "VS " + i.variableSymbol} {i.bankAccount && " · Účet " + i.bankAccount}
        </p>
      )}
      <table>
        <thead>
          <tr>
            <th>Položka</th>
            <th>Množství</th>
            <th>Jedn. cena v Kč{i.rate !== null && " bez DPH"}</th>
            <th>Celkem v Kč</th>
          </tr>
        </thead>
        <tbody>
          {i.items.map((item, k) => (
            <tr key={k}>
              <td>{item.description}</td>
              <td data-label="Množství">{item.quantity}</td>
              <td data-label={i.rate === null ? "Jedn. cena v Kč" : "Jedn. cena bez DPH v Kč"}>
                {money(item.unitNet)}
              </td>
              <td data-label="Celkem v Kč">{money(item.tax.gross)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="amounts">
        {i.rate !== null && (
          <>
            Základ daně · {money(i.tax.net)} Kč
            <div>
              DPH {i.rate} % · {money(i.tax.vat)} Kč
            </div>
          </>
        )}
        {i.tax.gross !== i.claim.original && <div>Před zaokrouhlením · {money(i.tax.gross)} Kč</div>}
      </div>
      <footer>
        Celkem<span>{money(i.claim.original)} Kč</span>
      </footer>
    </Sheet>
  );
}
export function InvoicePreview({ invoice: i, layout }: { invoice: Invoice; layout: InvoiceLayout }) {
  const { workspace } = useOutletContext<Context>();
  const [template, setTemplate] = useState("");
  const [chosen, setChosen] = useState<InvoiceLayout | null>(null);
  return (
    <>
      <Tooltip title="Náhled faktury">
        <IconButton
          data-action="preview"
          size="small"
          aria-label="Náhled faktury"
          onClick={() => {
            setChosen(layout);
            setTemplate(workspace.documents.templateId ?? "");
          }}
        >
          <Preview fontSize="small" />
        </IconButton>
      </Tooltip>
      {chosen && (
        <Dialog fullWidth maxWidth="md" open onClose={() => setChosen(null)} aria-labelledby="preview-title">
          <PreviewHeader id="preview-title">
            <strong>Náhled faktury</strong>
            {!template && <LayoutChoice layout={chosen} choose={setChosen} />}
            <IconButton aria-label="Zavřít náhled" onClick={() => setChosen(null)}>
              <Close />
            </IconButton>
          </PreviewHeader>
          <DialogContent dividers>
            <TemplateSelect value={template} choose={setTemplate} />
            {template ? <TemplatePreview id={template} invoice={i.id} /> : <InvoiceSheet invoice={i} layout={chosen} />}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
