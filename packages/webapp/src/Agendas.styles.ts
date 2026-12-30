import { styled } from "@mui/material/styles";
import { Paper, Table } from "@mui/material";
import { theme, border, compact } from "./theme.js";

export const InvoicePanel = styled(Paper)({
  overflow: "hidden",
  boxShadow: "0 2px 4px #19223703",
  flex: "none",
  "& .MuiTab-root": { padding: "14px 15px", fontSize: 13.5, minWidth: 76 },
  "@media (max-width: 1050px)": { "& .MuiTab-root": { minWidth: 60, padding: 10 } },
  "@media (max-width: 720px)": {
    "& .MuiTab-root": { padding: "10px 8px", fontSize: 12, flex: 1, minHeight: 40 },
    "& .MuiTabs-root": { minHeight: 40 },
  },
});

export const DetailHeading = styled("div")({
  display: "flex",
  alignItems: "center",
  gap: 12,
  justifyContent: "space-between",
  padding: "0 20px",
  borderBottom: border,
  "& .record": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 12,
    minWidth: 0,
    overflowWrap: "anywhere",
    fontWeight: 650,
    fontSize: 16,
  },
  "@media (max-width: 1050px)": { padding: "0 12px" },
  "@media (max-width: 720px)": { display: "block", padding: 0, "& .record": { padding: "12px 14px 4px" } },
});

export const TabContent = styled("div")({
  minHeight: 148,
  maxHeight: "clamp(240px, 35dvh, 360px)",
  overflow: "auto",
  "& .issuer-registration, & .internal-note": {
    borderTop: border,
    padding: "8px 16px",
    color: theme.palette.text.secondary,
    fontSize: 13,
    overflowWrap: "anywhere",
  },
  "& .internal-note": { whiteSpace: "pre-wrap" },
  "& td.description": { minWidth: 170, whiteSpace: "normal", overflowWrap: "anywhere" },
  "& td.description small": { display: "block", color: theme.palette.text.secondary, fontSize: 12 },
  [compact]: { minHeight: 125 },
  "@media (max-width: 720px)": { maxHeight: "none" },
});

export const InvoiceFacts = styled("div")({
  display: "grid",
  gridTemplateColumns: "1.15fr 1fr 1fr 1fr",
  padding: "16px 0",
  overflowWrap: "anywhere",
  fontSize: 13,
  lineHeight: 1.7,
  "& > div": { padding: "0 clamp(12px, 1.5vw, 25px)", minWidth: 0, alignContent: "center" },
  "& > div + div": { borderLeft: border },
  "& > div:not(.party) > div:not(.tax-group, .balance), & .tax-group > div": {
    display: "flex",
    justifyContent: "space-between",
    gap: 10,
    flexWrap: "wrap",
    padding: "2px 0",
  },
  "& .tax-group + .tax-group": { borderTop: border, marginTop: 4, paddingTop: 4 },
  "& span, & .party": { color: theme.palette.text.secondary },
  "& b": { fontWeight: 600, fontVariantNumeric: "tabular-nums" },
  "& strong": {
    display: "block",
    fontSize: 16,
    color: theme.palette.text.primary,
    fontWeight: 650,
    overflowWrap: "anywhere",
  },
  "& .balance": { textAlign: "right", marginTop: 4 },
  "& .balance strong": { fontSize: 21, lineHeight: 1.4, margin: "0 0 8px", letterSpacing: -0.5 },
  "& .balance .tinted": { padding: "5px 13px", backgroundColor: "#eeedff", fontSize: 13 },
  "& .balance .tinted:hover": { backgroundColor: "#e3e1ff" },
  [compact]: { padding: "12px 0" },
  "@media (max-width: 1050px)": {
    gridTemplateColumns: "1.2fr 1fr 1fr 1fr",
    fontSize: 12,
    "& .balance strong": { fontSize: 18 },
  },
  "@media (max-width: 720px)": {
    gridTemplateColumns: "1fr 1fr",
    padding: 0,
    "& > div": { padding: 12 },
    "& > div:nth-child(3)": { borderLeft: 0 },
    "& > div:nth-child(n + 3)": { borderTop: border },
    "& .party strong, & .balance strong": { fontSize: 15 },
  },
  "@media (max-width: 450px)": { "& > div": { padding: 10 }, "& > div:not(.party) > div": { fontSize: 11 } },
});

export const RegisterPanel = styled(Paper)({
  overflow: "hidden",
  boxShadow: "0 2px 4px #19223703",
  display: "flex",
  flexDirection: "column",
  minHeight: 0,
  flex: 1,
  "& > .MuiTableContainer-root": { flex: 1, minHeight: 0 },
  "@media (max-width: 720px)": { flex: "auto", "& > .MuiTableContainer-root": { flex: "auto", maxHeight: "70dvh" } },
});

export const RegisterFooter = styled("footer")({
  flexShrink: 0,
  padding: "8px 18px calc(8px + env(safe-area-inset-bottom))",
  borderTop: border,
  containerType: "inline-size",
  "& .MuiTablePagination-root": { display: "block", padding: 0, border: 0, color: theme.palette.text.secondary },
  "& .MuiTablePagination-toolbar": { padding: 0, minHeight: 40 },
  "& .MuiTablePagination-spacer": { display: "none" },
  "& .MuiTablePagination-selectLabel, & .MuiTablePagination-displayedRows": { fontSize: 13, margin: 0 },
  "& .MuiTablePagination-input": { fontSize: 13, margin: "0 16px 0 4px", color: theme.palette.text.primary },
  "& .MuiTablePagination-displayedRows": { marginLeft: "auto", fontVariantNumeric: "tabular-nums" },
  "& .MuiTablePagination-displayedRows b": { fontWeight: 600, color: theme.palette.text.primary },
  "& .MuiTablePagination-actions": { marginLeft: 12, display: "flex" },
  "& .MuiIconButton-root": { padding: 6 },
  "@media(max-width:720px)": { paddingInline: 10 },
  "@container (max-width: 530px)": {
    "& .MuiTablePagination-toolbar": { flexWrap: "wrap", rowGap: 4 },
    "& .MuiTablePagination-input": { marginRight: 4 },
    "& .MuiTablePagination-displayedRows": { textAlign: "right", flex: "1 1 54px" },
    "& .MuiTablePagination-actions": { margin: 0, flexBasis: "100%", justifyContent: "center" },
  },
});

export const PurchaseDetail = styled("div")({
  display: "flex",
  gap: 20,
  justifyContent: "space-between",
  padding: 20,
  fontSize: 13,
  borderBottom: border,
  color: theme.palette.text.secondary,
  overflow: "auto",
  "& small, & b": { display: "block", fontSize: 13 },
  "& b": { margin: "6px 0", color: "#192237", fontSize: 16 },
  "& > div:last-child": { textAlign: "right" },
  "@media (max-width: 760px)": { flexDirection: "column", gap: 8, "& > div:last-child": { textAlign: "left" } },
});

export const AgendaTable = styled(Table)({
  "& .invoice-row": { cursor: "pointer" },
  "& td .number": { fontWeight: 600, fontSize: "inherit", color: "#4b40c7" },
  "& td .number:hover, & td .number:focus-visible": { textDecoration: "underline" },
  "& .num": { display: "block", textAlign: "right" },
  "& tbody .selected": { backgroundColor: "#f0efff" },
  "& tbody tr.selected td": { borderColor: "#dcd9fc" },
  "& tbody tr.selected td:first-child": { boxShadow: `inset 3px 0 ${theme.palette.primary.main}` },
});

export const CompactTable = styled(AgendaTable)({
  tableLayout: "fixed",
  "& th": { height: 38, padding: "5px 10px" },
  "& td:not(.empty)": { height: 38, padding: "3px 10px", fontSize: 13 },
  "& th:first-child, & td:first-child": { paddingLeft: 18 },
  "& th:last-child, & td:last-child": { paddingRight: 14 },
  "& .truncate": { display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  "& .row-actions": { textAlign: "right" },
  "& .row-actions .MuiSvgIcon-root": { fontSize: 18 },
  "& .row-actions .MuiIconButton-root": { padding: 6 },
  "@media (hover: hover) and (pointer: fine)": {
    "& tbody tr:not(:hover):not(:focus-within) .row-actions .MuiIconButton-root": {
      opacity: 0,
      pointerEvents: "none",
    },
  },
});
