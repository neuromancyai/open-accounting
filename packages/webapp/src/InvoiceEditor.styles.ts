import { styled } from "@mui/material/styles";
import { DetailColumn } from "./DetailPage.styles.js";

export const InvoiceSurface = styled("div")({
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  padding: "24px 30px",
  fontSize: 14,
  "@media(max-width:1130px)": { padding: 16 },
  "@media(max-width:720px)": { padding: 12 },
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
  "& .invoice-fields .MuiFormHelperText-root:has(.field-feedback)": {
    margin: "2px 0 -7px", fontSize: 12, lineHeight: "16px",
  },
  "& .invoice-party .picker > button": { marginBottom: 11 },
  "& .invoice-fields :is(input, select)": { scrollMarginBlock: 36 },
  "& .invoice-party .party-details": { gap: 18 },
  "& .received .party-details": { gridTemplateColumns: "2fr 1fr 1fr" },
  "& .party-details .MuiInputBase-readOnly": { backgroundColor: "#fafbfe" },
  "& .party-details .MuiInputBase-readOnly fieldset": { borderColor: theme.palette.divider },
  "& .invoice-number, & .posting-fields, & .payment-fields, & .dates": {
    display: "grid", alignItems: "start", minWidth: 0, gap: 18,
  },
  "& .invoice-number, & .posting-fields": { gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))" },
  "& .payment-fields": { gridTemplateColumns: "repeat(6, minmax(0, 1fr))" },
  "& .payment-fields .header-fields": { display: "contents" },
  "& .payment-fields > *, & .payment-fields .header-fields > *": { gridColumn: "span 3" },
  "& .payment-fields .header-fields > .number-series": { gridColumn: "1/-1" },
  "& .payment-fields .symbol": { gridColumn: "span 2" },
  "& .payment-fields .MuiAutocomplete-root": { minWidth: 0 },
  "& .dates": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
  "& .received .dates": {
    gridTemplateColumns: "repeat(2, minmax(0, 1fr)) minmax(0, 1.25fr) repeat(3, minmax(0, 1fr))",
    columnGap: 12,
  },
  "& .attachment": {
    display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6, minWidth: 0,
    "& .MuiButton-root": { minWidth: 0 },
    "& .filename": { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
    "& .MuiAlert-root": { flexBasis: "100%" },
  },
  "& .invoice-totals": { marginTop: 18 },
  "& .actions": { marginTop: 16 },
  "& .secondary": { marginRight: "auto", minWidth: 0 },
  "@container (max-width: 880px)": {
    "& .received .dates": { gridTemplateColumns: "repeat(3, minmax(0, 1fr))" },
  },
  "@container (max-width: 720px)": {
    "& .invoice-party .party-details": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
    "& .invoice-party .party-details > :first-of-type": { gridColumn: "1/-1" },
    "& .actions": { flexWrap: "wrap" },
  },
  "@container (max-width: 560px)": {
    "& .received .dates": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
    "& .payment-fields": { gridTemplateColumns: "minmax(0, 1fr)" },
    "&& .payment-fields .header-fields > *, && .payment-fields > *": { gridColumn: "auto" },
    "& .secondary": { flexBasis: "100%" },
    "& fieldset.invoice-fields, & .invoice-number, & .posting-fields, & .invoice-party, & .invoice-party .party-details, & .dates, & .payment-fields": { gap: "16px 10px" },
  },
  "@container (max-width: 425px)": {
    "& .issued .dates": { gridTemplateColumns: "minmax(0, 1fr)" },
  },
  "@container (max-width: 365px)": {
    "& .received .dates": { gridTemplateColumns: "minmax(0, 1fr)" },
  },
}));
