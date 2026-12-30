import { styled } from "@mui/material/styles";
import { DetailColumn } from "./DetailPage.styles.js";

export const InvoiceSurface = styled("div")({
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  padding: "24px 30px",
  fontSize: 14,
  scrollPaddingBottom: 92,
  "@media(max-width:1130px)": { padding: 16 },
  "@media(max-width:720px)": { padding: 12, scrollPaddingBottom: 144 },
});

export const InvoiceColumn = styled(DetailColumn)(({ theme }) => ({
  "& .direction-icon": {
    flexShrink: 0, display: "grid", placeItems: "center", width: 38, height: 40, borderRadius: 10,
  },
  "& .title": { display: "flex", alignItems: "center", gap: 4 },
  "& fieldset": { minWidth: 0 },
  "& fieldset.invoice-fields": {
    border: 0, margin: 0, padding: 0, display: "grid", gap: 18, gridTemplateColumns: "minmax(0, 1fr)",
  },
  "& .invoice-party": { minWidth: 0, gap: 18, gridTemplateColumns: "minmax(0, 1fr)" },
  "& .invoice-party .picker": { minWidth: 0 },
  "& .invoice-party .party-details": { gap: 18, gridTemplateColumns: "2fr 1fr 1fr" },
  "& .party-details .MuiInputBase-readOnly": { backgroundColor: "#fafbfe" },
  "& .party-details .MuiInputBase-readOnly fieldset": { borderColor: theme.palette.divider },
  "& .payment-fields, & .dates, & .extras": {
    display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", alignItems: "start", minWidth: 0, gap: 18,
  },
  "& .payment-fields .header-fields": { display: "contents" },
  "&& .payment-fields .header-fields > .number-series": { gridColumn: "1/-1" },
  "& .payment-fields .MuiAutocomplete-root": { minWidth: 0 },
  "& .extras": { gridTemplateColumns: "1fr 3fr" },
  "& .received .payment-fields, & .received .dates": { gridTemplateColumns: "repeat(5, minmax(0, 1fr))" },
  "& .attachment": {
    display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6, minWidth: 0,
    "& .MuiButton-root": { minWidth: 0 },
    "& .filename": { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
    "& .MuiAlert-root": { flexBasis: "100%" },
  },
  "& .pinned": {
    position: "sticky", bottom: -1, zIndex: 2, paddingBlock: 12, margin: "6px 0 -12px",
    background: theme.palette.background.paper,
  },
  "& .actions": { marginTop: 16 },
  "& .secondary": { marginRight: "auto", minWidth: 0 },
  "@container (max-width: 880px)": {
    "& .received .payment-fields, & .received .dates": { gridTemplateColumns: "repeat(6, minmax(0, 1fr))" },
    "& .received .header-fields > *, & .received .dates > *": { gridColumn: "span 2" },
    "& .received .payment-fields > .MuiFormControl-root, & .received .payment-fields > .MuiAutocomplete-root, & .received .dates > :nth-last-child(-n+2)": { gridColumn: "span 3" },
  },
  "@container (max-width: 720px)": {
    "& .payment-fields, & .dates, & .invoice-party .party-details": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
    "& .invoice-party .party-details > :first-of-type": { gridColumn: "1/-1" },
    "& .extras": { gridTemplateColumns: "minmax(0, 1fr)" },
    "& .actions": { flexWrap: "wrap" },
  },
  "@container (max-width: 560px)": {
    "& .received .payment-fields, & .received .dates": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
    "&& .received .header-fields > *, && .received .payment-fields > *, && .received .dates > *": {
      gridColumn: "auto",
    },
    "&& .received .payment-fields > .MuiAutocomplete-root:last-child, && .received .dates > .MuiFormControl-root:last-child": { gridColumn: "1/-1" },
    "& .secondary": { flexBasis: "100%" },
    "& fieldset.invoice-fields, & .invoice-party, & .invoice-party .party-details, & .dates, & .payment-fields": { gap: "16px 10px" },
  },
  "@container (max-width: 365px)": {
    "& .dates, & .payment-fields, & .received .dates, & .received .payment-fields": { gridTemplateColumns: "minmax(0, 1fr)" },
  },
  "@media(max-height: 580px)": { "& .pinned": { position: "static" } },
}));
