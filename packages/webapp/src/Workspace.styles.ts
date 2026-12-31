import { Menu } from "@mui/material";
import { styled } from "@mui/material/styles";
import { theme, border, compact } from "./theme.js";

const headerHeight = 56;
const sidebarBorder = "1px solid #39455c";
const sidebarMotion = "210ms cubic-bezier(0.4, 0, 0.2, 1)";
export const workspaceDrawer = "(max-width: 1280px)";

export const WorkspaceLayout = styled("div")({
  display: "grid",
  gridTemplateColumns: "auto auto minmax(0, 1fr)",
  gridTemplateRows: "auto minmax(0, 1fr)",
  height: "100dvh",
  minHeight: 540,
  "& > main": { gridColumn: 3, gridRow: 2, minHeight: 0 },
  "& .brand": {
    display: "inline-flex",
    alignItems: "center",
    minHeight: 44,
    gap: 9,
    color: "inherit",
    fontSize: 17,
    fontWeight: 650,
    letterSpacing: -0.5,
    whiteSpace: "nowrap",
  },
  "@media (max-width: 720px)": { height: "auto", minHeight: "100dvh" },
  "&:has([data-view=documents], [data-view=journal], [data-contact-actions], [data-view=inbox], [data-view=contact], [data-document-editor][data-direction])": { height: "100dvh", minHeight: 0 },
  "& main > .heading": { margin: "24px 30px 0" },
  [compact]: { "& main > .heading": { margin: "16px 16px 0" } },
  "@media (max-width: 760px)": { "& main > .heading": { margin: "12px 12px 0" } },
});

export const SidePanel = styled("aside")({
  gridColumn: 1,
  gridRow: "1 / -1",
  display: "flex",
  flexDirection: "column",
  width: 232,
  height: "100%",
  background: "#192237",
  color: "#fbfcff",
  padding: "0 15px 10px",
  '&[data-mobile="true"]': { paddingBottom: 20 },
  "& .brand": {
    marginInline: -15,
    paddingLeft: 24,
    flexShrink: 0,
    height: headerHeight,
    borderBottom: sidebarBorder,
  },
  "& .company": {
    flexShrink: 0,
    gap: 9,
    textAlign: "left",
    background: "#253149",
    border: sidebarBorder,
    borderRadius: 9,
    padding: "12px 9px",
    color: "#fff",
    fontSize: 13,
    fontWeight: 600,
  },
  "& .company > span.sidebar-label": {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    flex: 1,
  },
  "& .company small": { display: "block", color: "#acb8d2", fontSize: 12, fontWeight: 400, paddingTop: 2 },
  "& .company svg": { color: "#b7c0d8" },
  "& .sidebar-toggle": {
    flexShrink: 0,
    justifyContent: "flex-start",
    paddingLeft: 16,
    marginTop: 6,
    height: 34,
    borderRadius: 8,
    gap: 11,
    color: "#a9b6ce",
    fontSize: 13,
    fontWeight: 500,
    "& svg": { fontSize: 18 },
    "&:hover, &:focus-visible": { background: "#253149", color: "#fff" },
  },
  "& :focus-visible": { outline: "2px solid #b6b1ff", outlineOffset: -2 },
  "& .sidebar-navigation": {
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    scrollbarWidth: "thin",
    scrollbarColor: "#43506a transparent",
    marginTop: 15,
    marginBottom: 16,
  },
  "& nav .MuiButton-root": {
    width: "100%",
    fontSize: 14,
    justifyContent: "flex-start",
    fontWeight: 500,
    color: "#d3daea",
    margin: "1px 0",
    padding: "7px 14px",
  },
  "& nav .MuiButton-root:hover, & .company:hover": { backgroundColor: "#2a3750" },
  "& nav .MuiButton-root[aria-current]": { background: "#554bd2", color: "#fff", fontWeight: 600 },
  "& nav .MuiButton-root[aria-current]:hover": { backgroundColor: "#6258df" },
  "& nav .MuiButton-startIcon": { alignItems: "center", height: "1lh", marginRight: 11 },
  '&[data-mobile="false"]': {
    // Clip the labels as the panel narrows, keeping the icons anchored to the left.
    "& .brand, & nav .MuiButton-root, & .company, & .sidebar-toggle": {
      minWidth: 0,
      overflow: "hidden",
      whiteSpace: "nowrap",
    },
    "& .brand img": { flexShrink: 0 },
    "& nav .MuiButton-startIcon": { flexShrink: 0, marginLeft: 1, marginRight: 10 },
    "& .company": { justifyContent: "flex-start", paddingLeft: 12, gap: 8 },
    "@media (prefers-reduced-motion: no-preference)": {
      transition: `width ${sidebarMotion}`,
      "& .sidebar-label": { transition: "opacity 110ms ease-out 85ms" },
      "& .sidebar-toggle svg": { transition: `transform ${sidebarMotion}` },
      '&[data-collapsed="true"]': {
        "& .sidebar-label": { transition: "opacity 75ms ease-out" },
      },
    },
  },
  "@media (max-height: 780px)": {
    '&[data-mobile="true"]': { paddingBottom: 12 },
    "& .sidebar-navigation": { marginBlock: 12 },
    "& nav .MuiButton-root": { paddingBlock: 5 },
  },
  "@media (max-width: 475px)": {
    "&:has(+ #settings-navigation)": {
      flexShrink: 2,
      minWidth: 128,
      paddingInline: 8,
      "& nav .MuiButton-root": { fontSize: 13, paddingInline: 10 },
      "& nav .MuiButton-startIcon": { marginRight: 7 },
      "& .company": { paddingInline: 7, gap: 5 },
      "& .company > svg:first-child": { display: "none" },
    },
  },
  '&[data-collapsed="true"]': {
    width: 80,
    "& .sidebar-label": { opacity: 0 },
    "& .sidebar-toggle svg": { transform: "rotate(180deg)" },
  },
});

export const WorkspaceHeader = styled("header")({
  gridColumn: "2 / -1",
  gridRow: 1,
  display: "flex",
  alignItems: "center",
  gap: 8,
  background: "white",
  borderBottom: border,
  padding: "0 30px",
  height: headerHeight,
  '& [data-action="user-menu"]': { marginLeft: "auto", padding: 5, marginRight: -5, flexShrink: 0 },
  '& [data-action="user-menu"][aria-expanded="true"]': { background: "#eeedff" },
  "& .MuiAvatar-root": {
    width: 34,
    height: 34,
    background: theme.palette.primary.main,
    fontSize: 13,
    fontWeight: 600,
  },
  ["@media " + workspaceDrawer]: { padding: "0 12px" },
});

export const UserActions = styled(Menu)({
  "& .MuiMenu-paper": {
    minWidth: 168,
    marginTop: 5,
    border,
    borderRadius: 12,
    boxShadow: "0 8px 26px #1922371a",
  },
  "& .MuiMenu-list": { padding: 5 },
  "& .MuiMenuItem-root": { minHeight: 40, paddingInline: 12, fontSize: 14, borderRadius: 8 },
  "& .MuiListItemIcon-root": { minWidth: 32, color: theme.palette.text.secondary },
});

export const SettingsPane = styled("div")({
  display: "flex",
  flexDirection: "column",
  minWidth: 0,
  minHeight: 0,
  flex: 1,
  containerType: "inline-size",
});
export const SettingsLinks = styled("nav")({
  gridColumn: 2,
  gridRow: 2,
  width: 210,
  overflowX: "hidden",
  overflowY: "auto",
  padding: "16px 12px",
  backgroundColor: "white",
  borderRight: border,
  "& .MuiButton-root": {
    display: "flex",
    justifyContent: "flex-start",
    minWidth: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
    fontSize: 14,
    fontWeight: 500,
    padding: "8px 14px",
    margin: "2px 0",
    color: "#39465e",
  },
  "& .MuiButton-startIcon": { color: theme.palette.text.secondary, marginRight: 11, flexShrink: 0 },
  "& .MuiButton-startIcon .MuiSvgIcon-root": { fontSize: 19 },
  "& .MuiButton-root[aria-current]": { color: theme.palette.primary.main, backgroundColor: "#eeedff", fontWeight: 600 },
  "& [aria-current] .MuiButton-startIcon": { color: "inherit" },
  "@media (prefers-reduced-motion: no-preference)": {
    transition: `width ${sidebarMotion}`,
    "& .sidebar-label": { transition: "opacity 110ms ease-out 85ms" },
    '&[data-collapsed="true"] .sidebar-label': { transition: "opacity 75ms ease-out" },
  },
  '&[data-collapsed="true"]': {
    width: 64,
    "& .sidebar-label": { opacity: 0 },
  },
  ["@media " + workspaceDrawer]: {
    minWidth: 0,
    borderRight: 0,
  },
  "@media (max-width: 475px)": {
    paddingInline: 8,
    "& .MuiButton-root": { fontSize: 13, paddingInline: 10, whiteSpace: "normal", textAlign: "left" },
    "& .MuiButton-startIcon": { marginRight: 7 },
  },
});
