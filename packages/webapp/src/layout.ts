import { styled } from "@mui/material/styles";
import { Chip } from "@mui/material";
import { theme, border, compact } from "./theme.js";

export const PageMain = styled("main")({ minWidth: 0, flex: 1, display: "flex", flexDirection: "column" });

export const PageTitle = styled("h1")({
  ...theme.typography.h5,
  margin: 0,
  "@media (max-width: 600px)": { fontSize: 21 },
});

export const PageHeading = styled("div")({
  display: "flex",
  alignItems: "center",
  gap: 12,
  "& h1": { marginRight: "auto" },
  "& .MuiButton-root": { whiteSpace: "nowrap" },
  "& .MuiButton-root.MuiButton-contained": { padding: "8px 18px" },
  "@media (max-width: 720px)": {
    gap: 4,
    "& .MuiButton-root": { fontSize: 12, padding: "7px 10px" },
  },
});

export const Content = styled("div")({
  display: "flex",
  minHeight: 0,
  flex: 1,
  flexDirection: "column",
  gap: 18,
  padding: "18px 30px 24px",
  [compact]: { padding: "12px 16px 16px", gap: 12 },
  "@media (max-width: 720px)": { padding: 12 },
});

export const Tools = styled("div")({
  display: "flex",
  alignItems: "center",
  gap: 12,
  padding: "14px 18px",
  borderBottom: border,
  "& .search": { maxWidth: 365 },
  "& .filter": { maxWidth: 175, marginLeft: "auto" },
  "& .MuiInputBase-root": { fontSize: 13.5, height: 37 },
  "& fieldset": { borderColor: "#d9deea" },
  [compact]: { padding: "10px 14px" },
  "@media (max-width: 720px)": {
    "& kbd": { display: "none" },
    gap: 8,
    padding: 10,
    "& .filter": { maxWidth: 139 },
    "& .MuiInputBase-root": { fontSize: 12 },
  },
});

export const TableFooter = styled("footer")({
  display: "flex",
  alignItems: "center",
  gap: 26,
  padding: "13px 18px",
  fontSize: 12.5,
  color: theme.palette.text.secondary,
  borderTop: border,
  "& span:first-child": { marginLeft: "auto" },
  "& b": { color: theme.palette.text.primary, fontSize: 13.5, marginLeft: 6, fontWeight: 650 },
  "@media (max-width: 720px)": {
    flexWrap: "wrap",
    gap: 6,
    justifyContent: "space-between",
    "& span:first-child": { marginLeft: 0 },
  },
});

export const StatusChip = styled(Chip)({
  "&.MuiChip-root": { fontSize: 12, fontWeight: 600, borderRadius: 6, height: 23 },
  "& .MuiChip-label": { color: "inherit", padding: "0 9px" },
  "&.partial": { background: "#fff2d6", color: "#915b13" },
  "&.paid": { background: "#def6ed", color: "#147253" },
  "&.unpaid": { background: "#e7effe", color: "#315d9f" },
  "&.late": { background: "#ffeaeb", color: "#b23343" },
  "&.scoped": { color: "#116748", background: "#dbf8e9" },
  "&.planned": { color: "#54617b", background: "#eef1f7" },
});
