import { MenuItem, TextField, type TextFieldProps } from "@mui/material";
import { EvidenceKind } from "@open-accounting/ontology";
import { DocumentTypeOption } from "./DocumentType.js";

const typeOptions = EvidenceKind.options.map((kind) => (
  <MenuItem key={kind} value={kind}>
    <DocumentTypeOption kind={kind} />
  </MenuItem>
));

// Keep raw printed values editable in exactly the same way during review and in the document.
export function ObservationInput({ field, ...props }: TextFieldProps & { field: string }) {
  if (field === "kind") return <TextField {...props} select>{typeOptions}</TextField>;
  if (field === "note" || field === "shippingAddress") return <TextField {...props} multiline maxRows={5} />;
  return <TextField {...props} type="text" />;
}
