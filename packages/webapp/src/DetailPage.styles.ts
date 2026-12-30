import { styled } from "@mui/material/styles";
import { editorColumn, editorActions } from "./DocumentEditor.styles.js";

export const DetailColumn = styled("div")({
  ...editorColumn,
  containerType: "inline-size",
  paddingBottom: 32,
  "& .detail > .MuiPaper-root": { padding: "22px 26px 26px", minWidth: 0 },
  "& .detail > .MuiPaper-root:empty": { display: "none" },
  "&& .detail": { padding: 0, borderRadius: 0, overflow: "visible" },
  "& .inline .MuiButton-root": { minWidth: 0, maxWidth: "100%", overflowWrap: "anywhere" },
  "& .actions": { ...editorActions, marginTop: 24 },
  "& .MuiInputBase-root": { fontSize: 14 },
  "@media(max-width:720px)": {
    paddingBottom: 20,
    "& .detail": { gap: 12 },
    "& .detail > .MuiPaper-root": { padding: 16 },
    "& .actions": { marginTop: 16 },
    "&& .grid": { gridTemplateColumns: "minmax(0, 1fr)" },
  },
});
export const DetailHeader = styled("div")({
  display: "flex",
  alignItems: "center",
  gap: 12,
  "& > div": { flex: 1, minWidth: 0 },
  "& [data-recognition-icon=manual]": { position: "relative", top: 1 },
  "& small": { display: "block", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  "& .header-tools": { display: "flex", alignItems: "center", gap: 12, flexShrink: 0 },
  "& .header-tools:empty": { display: "none" },
  "@container (max-width: 560px)": {
    "& .header-tools": { flexDirection: "column-reverse", gap: 0 },
  },
  marginBottom: 18,
  "@container (max-width: 490px)": {
    "& .go-back": { minWidth: 36, padding: 8 },
    "& .go-back .MuiButton-startIcon": { margin: 0 },
    "& .go-back .caption": { display: "none" },
  },
  "@container (max-width: 600px)": {
    gap: 8,
    // Keep room for two title lines and the filename when the header actions disappear.
    minHeight: 67,
    "& h1": { fontSize: 17 },
    "& [data-document-title] > :first-child": {
      display: "-webkit-box",
      WebkitBoxOrient: "vertical",
      WebkitLineClamp: 2,
      whiteSpace: "normal",
      overflowWrap: "anywhere",
    },
  },
});
