import { TemplatePreview } from "./DocumentFiles.js";
import { InvoiceDownload } from "./InvoicePdf.js";
import { useWork } from "./WorkSession.js";
import { useState } from "react";
import { useOutletContext } from "react-router";
import type { Context } from "./Workspace.js";
import { Dialog, DialogContent, DialogTitle, IconButton, Tooltip } from "@mui/material";
import { styled } from "@mui/material/styles";
import Preview from "@mui/icons-material/VisibilityOutlined";
import Close from "@mui/icons-material/Close";
import type { Invoice } from "@open-accounting/ontology";

const PreviewHeader = styled(DialogTitle)({
  display: "flex",
  alignItems: "center",
  gap: 12,
  flexWrap: "wrap",
  fontSize: 17,
  "& strong": { marginRight: "auto" },
  "@media(max-width:600px)": { padding: 12, gap: 6 },
});
export function InvoicePreview({ invoice, remaining }: { invoice: Invoice; remaining: string }) {
  const { workspace: { documents } } = useOutletContext<Context>();
  const template = documents.templateId ?? documents.layout;
  const [open, setOpen] = useState(false);
  const draft = useWork().detail?.work.snapshot.change.operations.some(
    ({ command }) => command.type === "issue" && command.data.number === invoice.number,
  ) ?? false;
  return (
    <>
      <Tooltip title="Náhled faktury">
        <IconButton
          data-action="preview"
          size="small"
          aria-label="Náhled faktury"
          onClick={() => setOpen(true)}
        >
          <Preview fontSize="small" />
        </IconButton>
      </Tooltip>
      {open && (
        <Dialog fullWidth maxWidth="md" open onClose={() => setOpen(false)} aria-labelledby="preview-title">
          <PreviewHeader id="preview-title">
            <strong>Náhled faktury</strong>
            <IconButton aria-label="Zavřít náhled" onClick={() => setOpen(false)}>
              <Close />
            </IconButton>
          </PreviewHeader>
          <DialogContent dividers>
            <InvoiceDownload template={template} invoice={invoice} remaining={remaining} draft={draft} />
            <TemplatePreview template={template} invoice={invoice} remaining={remaining} draft={draft} />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
