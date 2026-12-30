import { useState, type DragEvent } from "react";
import { styled } from "@mui/material/styles";
import { theme } from "./theme.js";

// Podklady accepts drops across its list. A smaller picker can use the same handlers on the button.
export function useFileDrop(enabled: boolean, upload: (files: File[]) => void) {
  const [dragging, setDragging] = useState(false);
  const handlers = {
    onDragOver(event: DragEvent) {
      event.preventDefault();
      if (enabled && event.dataTransfer.types.includes("Files")) setDragging(true);
    },
    onDragLeave(event: DragEvent) {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop(event: DragEvent) {
      event.preventDefault();
      setDragging(false);
      if (enabled && event.dataTransfer.files.length) upload(Array.from(event.dataTransfer.files));
    },
  };
  return { dragging, handlers };
}

export const DropZone = styled("button")({
  position: "relative",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: 5,
  minHeight: 164,
  padding: "22px 16px",
  overflow: "hidden",
  border: "1.5px dashed #b3b0ef",
  borderRadius: 14,
  background: "#fafaff",
  color: "inherit",
  font: "inherit",
  fontSize: 16,
  textAlign: "center",
  textWrap: "balance",
  cursor: "pointer",
  "& svg": {
    fontSize: 48,
    padding: 9,
    marginBottom: 5,
    borderRadius: 14,
    color: theme.palette.primary.main,
    background: "#eeedff",
  },
  "& strong": { color: theme.palette.primary.main, fontWeight: 650 },
  "&:enabled:hover, &[data-dragging=true]": {
    borderColor: theme.palette.primary.main,
    background: "#f6f6fc",
    "& svg": { background: "#e4e2ff" },
  },
  "&:focus-visible": { outline: "2px solid " + theme.palette.primary.main, outlineOffset: 3 },
  "&:disabled": { cursor: "wait" },
  "& .MuiLinearProgress-root": { position: "absolute", bottom: 0, insetInline: 0 },
  "@media (max-width: 600px)": { minHeight: 144, padding: "16px 12px", fontSize: 15 },
});
