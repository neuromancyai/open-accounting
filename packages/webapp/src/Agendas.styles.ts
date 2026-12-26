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
  "& .record": { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, fontWeight: 650, fontSize: 16 },
  "@media (max-width: 1050px)": { padding: "0 12px" },
  "@media (max-width: 720px)": { display: "block", padding: 0, "& .record": { padding: "12px 14px 4px" } },
});

export const TabContent = styled("div")({
  minHeight: 148,
  maxHeight: 210,
  overflow: "auto",
  "& .issuer-registration": {
    borderTop: border,
    padding: "8px 16px",
    color: theme.palette.text.secondary,
    fontSize: 13,
    overflowWrap: "anywhere",
  },
  [compact]: { minHeight: 125 },
  "@media (max-width: 720px)": { maxHeight: "none" },
});

export const InvoiceFacts = styled("div")({
  display: "grid",
  gridTemplateColumns: "1.15fr 1fr 1fr 1fr",
  padding: "22px 0",
  fontSize: 13,
  lineHeight: 1.7,
  "& > div": { padding: "0 clamp(12px, 1.5vw, 25px)", minWidth: 0, alignContent: "center" },
  "& > div + div": { borderLeft: border },
  "& > div:not(.party, .balance) > div": {
    display: "flex",
    justifyContent: "space-between",
    gap: 10,
    flexWrap: "wrap",
    padding: "4px 0",
  },
  "& span, & .party": { color: theme.palette.text.secondary },
  "& b": { fontWeight: 600, whiteSpace: "nowrap" },
  "& strong": {
    display: "block",
    fontSize: 16,
    color: theme.palette.text.primary,
    fontWeight: 650,
    overflowWrap: "anywhere",
  },
  "& .balance": { textAlign: "right" },
  "& .balance strong": { fontSize: 21, lineHeight: 1.4, margin: "0 0 8px", letterSpacing: -0.5 },
  "& .balance .tinted": { padding: "5px 13px", backgroundColor: "#eeedff", fontSize: 13 },
  "& .balance .tinted:hover": { backgroundColor: "#e3e1ff" },
  [compact]: { padding: "14px 0", "& > div:not(.party, .balance) > div": { padding: "2px 0", gap: 4 } },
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
  "@media (max-width: 450px)": { "& > div": { padding: 10 }, "& > div:not(.party, .balance) > div": { fontSize: 11 } },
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
