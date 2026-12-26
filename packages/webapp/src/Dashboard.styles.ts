import { styled } from "@mui/material/styles";
import { Paper } from "@mui/material";
import { Content } from "./layout.js";
import { theme, border } from "./theme.js";

export const DashboardContent = styled(Content)({
  overflow: "auto",
  "& .subject-summary": {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "6px 16px",
    color: "#54617b",
    fontSize: 14,
  },
});

export const SummaryCards = styled("section")({
  display: "grid",
  gap: 18,
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  "& a": { display: "flex", alignItems: "center", gap: 16, padding: 24 },
  "& a:hover": { textDecoration: "none", borderColor: "#b9b8ec" },
  "& svg": { padding: 10, fontSize: 46, color: theme.palette.primary.main, borderRadius: 12, background: "#eeedff" },
  "& a:nth-child(2) svg": { background: "#e2f7ee", color: "#117454" },
  "& a:nth-child(3) svg": { background: "#fff3dc", color: "#a35c08" },
  "& span": { fontSize: 14, color: "#54617b" },
  "& strong": {
    display: "block",
    fontSize: "clamp(20px, 1.8vw, 28px)",
    fontWeight: 650,
    letterSpacing: "-0.04em",
    overflowWrap: "anywhere",
  },
  "& a > div": { minWidth: 0 },
  "@media (max-width: 1100px)": { gap: 12, "& a": { padding: 16, gap: 10 }, "& svg": { padding: 7, fontSize: 36 } },
  "@media (max-width: 720px)": {
    gridTemplateColumns: "minmax(0, 1fr)",
    "& a": { padding: "12px 16px" },
    "& a > div": { flex: 1, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 },
    "& strong": { fontSize: 17 },
    "& span": { fontSize: 13 },
  },
});

export const RecentLists = styled("div")({
  display: "grid",
  gap: 18,
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  "@media (max-width: 1100px)": { gap: 12 },
  "@media (max-width: 720px)": { gridTemplateColumns: "minmax(0, 1fr)" },
});

export const RecentPanel = styled(Paper)({
  "& .recent-row:hover, & .recent-heading a:hover": { textDecoration: "none" },
  "& .recent-empty svg": {
    padding: 10,
    fontSize: 46,
    color: "#7d87a0",
    borderRadius: 12,
    background: "#f3f5fa",
    marginBottom: 5,
  },
  "& .recent-row span": { minWidth: 0 },
  "& .recent-heading, & .recent-heading > a:first-child, & .recent-row": {
    display: "flex",
    gap: 9,
    alignItems: "center",
  },
  "& .recent-heading, & .recent-row": { padding: "17px 20px", justifyContent: "space-between", borderBottom: border },
  "& .recent-heading > a:first-child, & .recent-row": { color: "inherit" },
  "& .recent-heading > a:first-child:hover": { color: theme.palette.primary.main },
  "& .recent-heading h2": { margin: 0, fontSize: 17, fontWeight: 620, letterSpacing: "-0.025em" },
  "& .recent-heading > a:first-child svg": { fontSize: 17 },
  "& .recent-empty": {
    display: "flex",
    flexDirection: "column",
    gap: 10,
    justifyContent: "center",
    alignItems: "center",
    textAlign: "center",
    padding: "36px 18px",
    fontSize: 14,
    minHeight: 220,
    color: theme.palette.text.secondary,
  },
  "& .recent-empty b": { fontWeight: 500 },
  "& .recent-row:hover": { background: "#f8f8ff" },
  "& .recent-row": { fontSize: 14 },
  "& .recent-row b, & .recent-row strong": { fontWeight: 600 },
  "& .recent-row strong": { whiteSpace: "nowrap" },
  "& .recent-row small, & .recent-row b": {
    display: "block",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  "& .recent-row:last-child": { borderBottom: 0 },
  "@media (max-width: 1100px)": { "& .recent-heading": { padding: 14 } },
  "@media (max-width: 720px)": {
    "& .recent-empty": { padding: "20px 10px", minHeight: 160 },
    "& .recent-heading h2": { fontSize: 15 },
  },
});
