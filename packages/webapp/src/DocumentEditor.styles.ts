import { styled } from "@mui/material/styles";
import { border, theme } from "./theme.js";

export const editorColumn = { width: "100%", maxWidth: 960, margin: "0 auto" };
export const editorActions = {
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  flexWrap: "wrap",
  gap: 10,
} as const;

export const Editor = styled("div")({
  flex: 1,
  overflowY: "auto",
  padding: "24px 30px 56px",
  "& form": editorColumn,
  "& fieldset.section": {
    padding: "22px 26px 26px",
    margin: 0,
    border: 0,
    borderBottom: border,
    minWidth: 0,
    display: "grid",
    gap: 16,
  },
  "& .heading, & .attachment, & .line-title": {
    display: "flex",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
  },
  "& .heading": { marginBottom: 18 },
  "& .actions": { ...editorActions, padding: "20px 26px" },
  "& h1,& h2": { margin: 0, fontWeight: 650, marginRight: "auto", letterSpacing: -0.35 },
  "& h1": { fontSize: 24 },
  "& h2": { fontSize: 16 },
  "& .grid,& .line": { display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 16, alignItems: "center" },
  "& .grid:empty": { display: "none" },
  "@media(min-width:1051px)": {
    "& .grid.header-fields": { gridTemplateColumns: "repeat(auto-fit,minmax(182px,1fr))" },
  },
  "& .line": { gridTemplateColumns: "120px minmax(0,1fr) 100px 160px 36px", gap: 12 },
  "& .line.received": { gridTemplateColumns: "minmax(0,1fr) 110px 180px 36px" },
  "& .attachment": {
    background: "#f7f8ff",
    border: "1px dashed #c3c6ec",
    borderRadius: 10,
    padding: "12px 16px",
    fontSize: 13,
    color: theme.palette.text.secondary,
    overflowWrap: "anywhere",
  },
  "& .summary": {
    display: "block",
    textAlign: "right",
    fontSize: 16,
    fontWeight: 600,
    background: "#f0efff",
    borderRadius: 8,
    padding: 16,
    color: "#3d359d",
    fontVariantNumeric: "tabular-nums",
  },
  "& .help": { color: theme.palette.text.secondary, fontSize: 13 },
  "& .MuiInputBase-root": { fontSize: 14 },
  "& .links": { display: "grid", maxHeight: 180, overflowY: "auto", paddingLeft: 8 },
  "@media(max-width:1050px)": {
    "& .line,& .line.received": { gridTemplateColumns: "1fr 1.4fr 38px" },
    "& .line>.description": { gridColumn: "span 2" },
    "& .line.received>.description": { gridColumn: "1/-1" },
    "& .line>.description, & .line>.type": { gridRow: 1 },
  },
  "@media(max-width:720px)": {
    padding: "16px 12px 32px",
    "& fieldset.section": { padding: 16 },
    "& .actions": { padding: 16 },
    "& .grid": { gridTemplateColumns: "minmax(0,1fr)" },
    "& h1": { fontSize: 19 },
    "& .line": { gap: 8 },
    "& .summary": { fontSize: 14 },
  },
});
