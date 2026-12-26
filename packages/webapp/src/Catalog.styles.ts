import { styled } from "@mui/material/styles";
import { Paper } from "@mui/material";
import { PageMain } from "./layout.js";
import { theme, border } from "./theme.js";

export const CatalogMain = styled(PageMain)({
  "& h1": { fontWeight: 680, letterSpacing: "-0.04em", fontSize: 40, lineHeight: 1.15, margin: "6px 0 12px" },
  maxWidth: 1180,
  width: "100%",
  margin: "0 auto",
  padding: "34px 0 46px",
  "& > p": { fontSize: 16, color: theme.palette.text.secondary, maxWidth: 680, margin: "0 0 26px", lineHeight: 1.6 },
  "@media (max-width: 760px)": {
    padding: "22px 0",
    "& h1": { fontSize: 31 },
    "& > p": { fontSize: 14, marginBottom: 18 },
  },
});

export const LawRegister = styled(Paper)({
  "& td.scope": { minWidth: 270, whiteSpace: "normal" },
  "& td.scope small": { display: "block", fontSize: 12 },
  overflow: "hidden",
  display: "flex",
  flexDirection: "column",
  "& .tools": { display: "grid", gridTemplateColumns: "1.35fr 1fr 180px", padding: 20, gap: 14 },
  "& .MuiTableContainer-root": { maxHeight: "65dvh" },
  "& td": { whiteSpace: "normal", verticalAlign: "top" },
  "& .tools > *": { minWidth: 0 },
  "& thead th": { whiteSpace: "nowrap" },
  "& td:first-child": { minWidth: 130 },
  "& .statute-heading": { maxWidth: "22ch", lineHeight: 1.4 },
  "& td.since": { fontVariantNumeric: "tabular-nums" },
  "& .act-heading th": { background: "#f1f1ff" },
  "& td a": { fontWeight: 600 },
  "& td small": { display: "block", fontSize: 12, marginTop: 3 },
  "& td code": { display: "block", fontSize: 12, color: "#383a63", padding: 1 },
  "@media (max-width: 920px)": {
    "& .MuiTableContainer-root": { maxHeight: "none" },
    "& table, & tbody, & .act-heading, & .act-heading th": { display: "block" },
    "& thead": { position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" },
    "& .provision": {
      display: "grid",
      gridTemplateColumns: "1fr auto",
      alignItems: "center",
      gap: "8px 12px",
      padding: 14,
      borderBottom: border,
    },
    "& .provision td": { padding: 0, border: 0, minWidth: 0 },
    "& td.scope": { gridRow: 2, gridColumn: "span 2" },
    "& .provision td:nth-child(3)": { gridColumn: 2, gridRow: 1, justifySelf: "end" },
    "& .provision td.since": {
      gridRow: 3,
      gridColumn: 2,
      justifySelf: "end",
      color: theme.palette.text.secondary,
      fontSize: 12,
    },
    "& td.since::before": { content: '"Od verze "' },
    "& .provision td:last-child": {
      gridRow: 3,
      gridColumn: 1,
      display: "flex",
      gap: "0 6px",
      flexWrap: "wrap",
      overflowWrap: "anywhere",
    },
    "& .act-heading th": { padding: 14 },
  },
  "@media (max-width: 760px)": {
    "& .tools": { gridTemplateColumns: "1fr 1fr", padding: "14px 10px", gap: "14px 8px" },
    "& .tools > *:first-child": { gridColumn: "span 2" },
    "& .tools > *": { minWidth: 0 },
  },
});

export const ActMeta = styled("div")({
  display: "flex",
  alignItems: "center",
  gap: 20,
  "& > a": { display: "flex", alignItems: "center", gap: 20 },
  "& strong": { flex: 1, whiteSpace: "normal", minWidth: 0, fontSize: 14, fontWeight: 600 },
  "& strong a": { marginRight: 8, whiteSpace: "nowrap" },
  "& > a, & .act-version": { color: "#505976", whiteSpace: "nowrap", fontSize: 12 },
  "& time": { fontWeight: 600, color: "#313961", marginLeft: 3 },
  "& .act-version": { minWidth: 106, textAlign: "right", fontWeight: 600 },
  "@media (max-width: 1050px)": {
    flexWrap: "wrap",
    gap: "6px 12px",
    "& strong": { flexBasis: "100%" },
    "& > a": { flexWrap: "wrap", gap: "3px 12px" },
    "& .act-version": { minWidth: 0, marginLeft: "auto" },
  },
  "@media (max-width: 920px)": { "& .act-version": { margin: 0 } },
});
