import { useState } from "react";
import { styled } from "@mui/material/styles";
import Terminal from "@mui/icons-material/TerminalRounded";
import Xml from "@mui/icons-material/CodeRounded";
import Launch from "@mui/icons-material/OpenInNew";
import { api } from "./state.js";

function StatsResponse() {
  // Share the public response and polling subscription with the hero counters.
  const { stats } = api.endpoints.stats.useQueryState(undefined, {
    selectFromResult: ({ currentData }) => ({ stats: currentData }),
  });
  if (!stats) return <p>Odpověď API zatím není k dispozici</p>;
  const entries = Object.entries(stats);
  return (
    <ol>
      <li>{"{"}</li>
      {entries.map(([key, value], i) => (
        <li key={key}>
          {"  "}
          <i>{JSON.stringify(key)}</i>
          {": "}
          <b>{JSON.stringify(value)}</b>
          {i < entries.length - 1 ? "," : ""}
        </li>
      ))}
      <li>{"}"}</li>
    </ol>
  );
}

function InvoiceHeader() {
  return (
    <ol>
      <li>
        <i>{"<inv:invoiceHeader>"}</i>
      </li>
      <li>
        {"  "}
        <i>{"<inv:invoiceType>"}</i>
      </li>
      <li>
        {"    "}
        <b>issuedInvoice</b>
      </li>
      <li>
        {"  "}
        <i>{"</inv:invoiceType>"}</i>
      </li>
      <li>
        {"  "}
        <i>{"<inv:date>"}</i>
        <b>2026-03-10</b>
        <i>{"</inv:date>"}</i>
      </li>
      <li>
        <i>{"</inv:invoiceHeader>"}</i>
      </li>
    </ol>
  );
}

export function IntegrationExample() {
  const [xml, showXml] = useState(false);
  return (
    <Sample aria-label="Ukázky propojení" role="group">
      <div className="formats">
        <button type="button" aria-pressed={!xml} onClick={() => showXml(false)}>
          <Terminal /> API
        </button>
        <button type="button" aria-pressed={xml} onClick={() => showXml(true)}>
          <Xml /> POHODA XML
        </button>
      </div>
      <div className="console">
        <div className="request">
          {xml ? (
            <>
              <span>XML</span> faktury.xml
            </>
          ) : (
            <>
              <span>GET</span> /api/stats
            </>
          )}
        </div>
        <div className="code">{xml ? <InvoiceHeader /> : <StatsResponse />}</div>
        <div className="response">
          {xml ? (
            "Ukázka části hlavičky vydané faktury"
          ) : (
            <>
              <span>Statistiky za letošní rok</span>
              <a href="/api/stats" target="_blank" rel="noopener noreferrer">
                Otevřít JSON <Launch />
              </a>
            </>
          )}
        </div>
      </div>
    </Sample>
  );
}

const Sample = styled("div")({
  width: "100%",
  maxWidth: 570,
  justifySelf: "center",
  containerType: "inline-size",
  border: "1px solid #e1e4f0",
  borderRadius: 22,
  padding: 10,
  background: "white",
  boxShadow: "0 24px 70px -18px #3a367433,0 6px 12px #29286705",
  "& .formats": { display: "flex", gap: 6, padding: "3px 4px 12px" },
  "& button": {
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    font: "inherit",
    background: "transparent",
    border: 0,
    borderRadius: 10,
    padding: "10px 18px",
    color: "#63708a",
    fontWeight: 600,
    fontSize: "clamp(13px,3cqi,16px)",
  },
  "& button:hover": { background: "#f7f7ff" },
  '& button[aria-pressed="true"]': { color: "#5446d4", background: "#efedff" },
  "& button svg": { fontSize: 21 },
  "& .console": {
    padding: "0 5cqi",
    borderRadius: 15,
    color: "#eff0ff",
    background: "linear-gradient(130deg,#1d2341,#171a35)",
  },
  "& .request, & .code": {
    fontFamily: 'Consolas, "Courier New", monospace',
    fontSize: "clamp(12px,3.2cqi,17px)",
    lineHeight: 1.9,
  },
  "& .request": {
    display: "flex",
    alignItems: "center",
    gap: 13,
    paddingBlock: "4cqi",
    borderBottom: "1px solid #ffffff20",
  },
  "& .request span": {
    fontSize: ".85em",
    fontWeight: 700,
    color: "#7aefd2",
    background: "#73e4c918",
    borderRadius: 6,
    padding: "1px 9px",
  },
  "& .code": { paddingBlock: "5cqi", minHeight: "calc(11.4em + 10cqi)" },
  "& ol": { margin: 0, padding: 0, listStyle: "none", counterReset: "row" },
  "& li": {
    display: "block",
    paddingLeft: "2.3em",
    counterIncrement: "row",
    position: "relative",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  },
  "& li::before": { content: "counter(row)", color: "#8c95b5", position: "absolute", left: 0, userSelect: "none" },
  "& i": { color: "#ada9ff", fontStyle: "normal" },
  "& b": { color: "#8ce9d3", fontWeight: 500 },
  "& .response": {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
    fontSize: "clamp(12px,2.7cqi,14px)",
    color: "#ccd0ec",
    borderTop: "1px solid #ffffff20",
    paddingBlock: "4cqi",
  },
  "& .response a": {
    display: "flex",
    alignItems: "center",
    gap: 7,
    color: "white",
    fontWeight: 550,
    whiteSpace: "nowrap",
  },
  "& .response svg": { fontSize: "1.1em" },
  "@container(max-width:405px)": {
    "& button": { padding: "9px 13px" },
    "& .code": { minHeight: "calc(13.3em + 10cqi)" },
    "& li": { paddingLeft: "1.5em" },
  },
});
