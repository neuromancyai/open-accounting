import { createTheme } from "@mui/material/styles";

export const border = "1px solid #e4e8f1";
export const tableHeaderBackground = "#f7f8fb";
export const compact = "@media (max-height: 735px), (max-width: 1150px)";
const primary = "#5549d6";
const secondaryText = "#627089";

export const theme = createTheme({
  palette: {
    primary: { main: primary },
    text: { primary: "#20293d", secondary: secondaryText },
    background: { default: "#f5f6fa" },
    divider: "#e1e5ef",
  },
  shape: { borderRadius: 8 },
  typography: {
    fontFamily: '"Segoe UI", system-ui, sans-serif',
    fontSize: 14,
    button: { textTransform: "none", fontWeight: 600 },
    h5: { fontWeight: 650, letterSpacing: "-.6px" },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        ":root": { fontSynthesis: "none" },
        "html, body, #app": { height: "100%" },
        a: { color: "#5045c7", textDecoration: "none" },
        "a:not(.MuiButtonBase-root, .brand):hover": { textDecoration: "underline" },
        small: { color: secondaryText, lineHeight: 1.5 },
        kbd: {
          font: '11px "Segoe UI", sans-serif',
          border: "1px solid #dde1eb",
          borderRadius: 4,
          padding: "2px 5px",
          whiteSpace: "nowrap",
          color: "#76839b",
        },
      },
    },
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiTextField: { defaultProps: { size: "small", fullWidth: true } },
    MuiTable: {
      defaultProps: { size: "small" },
      styleOverrides: { root: { whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" } },
    },
    MuiTableHead: { styleOverrides: { root: { position: "sticky", top: 0, zIndex: 1 } } },
    MuiTableCell: {
      styleOverrides: {
        root: {
          fontSize: 13.5,
          padding: "11px 16px",
          borderColor: "#e7eaf2",
          "&.empty": { color: secondaryText, padding: 35, textAlign: "center" },
        },
        head: { fontSize: 12.5, color: "#5e6b83", fontWeight: 600, background: tableHeaderBackground, lineHeight: 1.4 },
      },
    },
    MuiPaper: { styleOverrides: { outlined: { borderRadius: 11 } } },
    MuiDialog: {
      defaultProps: { fullWidth: true, maxWidth: "xs" },
      styleOverrides: {
        root: { "@media (max-width: 720px)": { "& .MuiDialog-paper": { width: "calc(100% - 24px)", margin: 12 } } },
      },
    },
  },
});
