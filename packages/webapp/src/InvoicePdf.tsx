import { useEffect, useState, type ReactNode } from "react";
import { useOutletContext } from "react-router";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress } from "@mui/material";
import { styled } from "@mui/material/styles";
import Download from "@mui/icons-material/FileDownloadOutlined";
import Back from "@mui/icons-material/ArrowBackRounded";
import Done from "@mui/icons-material/Check";
import { bankAccountKey, type Invoice } from "@open-accounting/ontology";
import { renderIsdoc } from "@open-accounting/render/isdoc";
import type { Context } from "./Workspace.js";
import type { Scope } from "./state.js";
import { useWork } from "./WorkSession.js";
import { saveBlob, templateUrl } from "./DocumentFiles.js";
import { LoaderButton } from "./LoaderButton.js";

const Frame = styled("iframe")({ display: "block", width: "100%", height: "100%", border: 0 });
const filename = (i: Invoice, draft: boolean, extension = "pdf") =>
  (draft ? "Nahled-" : "") + "Faktura-" + i.number.replace(/[^\p{L}\p{N}._-]/gu, "-") + "." + extension;
const failed = "PDF se nepodařilo vytvořit. Zkuste to prosím znovu.";

async function requestPdf(scope: Scope, template: string, invoice: Invoice, { draft, signal }: {
  draft: boolean;
  signal?: AbortSignal;
}) {
  const response = await fetch(templateUrl(scope, template, "preview.pdf"), {
    method: "POST",
    headers: { "content-type": "application/json", "x-accounting": "1", "x-accounting-user": scope.username },
    body: JSON.stringify({ invoice, draft }),
    signal,
  });
  if (!response.ok) throw new Error(failed);
  const file = await response.blob();
  // Only enable issuance after a successful PDF response.
  if ((await file.slice(0, 5).text()) !== "%PDF-") throw new Error(failed);
  return file;
}

export function PdfDialog({
  title, filename, file, onClose, busy, error, warning, action, backLabel = "Zavřít",
}: {
  title: string;
  filename: string;
  file?: Blob;
  onClose: () => void;
  busy?: boolean;
  error?: string;
  warning?: string;
  action?: ReactNode;
  backLabel?: string;
}) {
  const [preview, setPreview] = useState<{ file: Blob; url?: string }>();
  const current = preview?.file === file ? preview : undefined;
  useEffect(() => {
    if (!file) return;
    let active = true;
    let url: string | undefined;
    // Never open a user-provided HTML or SVG blob in the application's origin.
    void file.slice(0, 5).text().then((header) => {
      if (!active) return;
      if (header === "%PDF-") url = URL.createObjectURL(file.slice(0, file.size, "application/pdf"));
      setPreview({ file, url });
    }).catch(() => {
      if (active) setPreview({ file });
    });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);
  return (
    <Dialog open fullScreen aria-labelledby="invoice-pdf-title" onClose={busy ? undefined : onClose}
      sx={{ "&& .MuiDialog-paper": { width: "100%", margin: 0 } }}>
      <DialogActions disableSpacing sx={{ px: { xs: 1.5, sm: 3 }, py: 1.5, gap: 1, flexWrap: "wrap" }}>
        <Button onClick={onClose} disabled={busy} startIcon={<Back />} sx={{ mr: { xs: "auto", md: 1 } }}>
          {backLabel}
        </Button>
        <DialogTitle id="invoice-pdf-title" sx={{
          p: 0, mr: "auto", overflowWrap: "anywhere", fontSize: 17,
          display: { xs: "none", md: "block" },
        }}>{title}</DialogTitle>
        {current?.url && (
          <Button component="a" download={filename} href={current.url} startIcon={<Download />}>
            Stáhnout PDF
          </Button>
        )}
        {action}
      </DialogActions>
      {error && <Alert severity="error">{error}</Alert>}
      {warning && <Alert severity="warning">{warning}</Alert>}
      <DialogContent dividers sx={{ p: 0, bgcolor: "background.default" }}>
        {!current ? (
          !error && <LinearProgress aria-label="Příprava náhledu" />
        ) : !current.url ? (
          <Alert severity="error">Soubor nelze otevřít jako PDF.</Alert>
        ) : navigator.pdfViewerEnabled === false ? (
          <Alert severity="info">Prohlížeč nepodporuje náhled PDF. Soubor si můžete stáhnout.</Alert>
        ) : (
          <Frame title={title} src={current.url + "#toolbar=0"} />
        )}
      </DialogContent>
    </Dialog>
  );
}

export function InvoicePdf({
  invoice, editing, onClose, onIssue, busy, error,
}: {
  invoice: Invoice;
  editing?: boolean;
  onClose: () => void;
  onIssue: () => void;
  busy: boolean;
  error?: string;
}) {
  const { scope, workspace: { documents } } = useOutletContext<Context>();
  const session = useWork();
  const theme = documents.templateId ?? documents.layout;
  const [preview, setPreview] = useState<{ invoice: Invoice; theme: string; file?: Blob }>();
  const missingAccount = invoice.paymentMethod === "transfer" && !bankAccountKey(invoice.bankAccount ?? "");
  const current = preview?.invoice === invoice && preview.theme === theme ? preview : undefined;
  useEffect(() => {
    const controller = new AbortController();
    void requestPdf(scope, theme, invoice, { draft: true, signal: controller.signal }).then((file) => {
      if (!controller.signal.aborted) setPreview({ invoice, theme, file });
    }).catch(() => {
      if (!controller.signal.aborted) setPreview({ invoice, theme });
    });
    return () => controller.abort();
  }, [scope, invoice, theme]);
  return (
    <PdfDialog
      title={"Náhled faktury · " + invoice.number}
      filename={filename(invoice, true)}
      file={current?.file}
      onClose={onClose}
      busy={busy}
      error={current && !current.file ? failed : error}
      warning={[
        editing && "Upravujete vystavenou fakturu. Zkontrolujte, zda ji už odběratel nedostal. Původní verze zůstane v historii.",
        missingAccount && (invoice.bankAccount ? "Zkontrolujte formát bankovního účtu pro platbu převodem"
          : "U platby převodem chybí bankovní účet"),
      ].filter(Boolean).join(" ")}
      backLabel="Zpět k úpravám"
      action={
        <LoaderButton type="button" loading={busy} disabled={!current?.file} startIcon={<Done />} onClick={onIssue}>
          {editing ? "Uložit změny" : session.id ? "Uložit do návrhu" : "Vystavit fakturu"}
        </LoaderButton>
      }
    />
  );
}

export function InvoiceDownloads({ template, invoice, draft }: {
  template: string;
  invoice: Invoice;
  draft: boolean;
}) {
  const { scope } = useOutletContext<Context>();
  const [busy, setBusy] = useState<"pdf" | "isdoc">();
  const [error, setError] = useState("");
  const download = async (format: "pdf" | "isdoc") => {
    setBusy(format);
    setError("");
    try {
      const file = format === "pdf"
        ? await requestPdf(scope, template, invoice, { draft })
        : new Blob([await renderIsdoc(invoice)], { type: "application/xml;charset=utf-8" });
      saveBlob(file, filename(invoice, draft, format));
    } catch {
      setError(format === "pdf" ? failed : "Soubor ISDOC se nepodařilo vytvořit");
    } finally {
      setBusy(undefined);
    }
  };
  return (
    <>
      <Button loading={busy === "pdf"} disabled={!!busy} startIcon={<Download />} onClick={() => download("pdf")}>
        Stáhnout PDF
      </Button>
      {!draft && (
        <Button loading={busy === "isdoc"} disabled={!!busy} startIcon={<Download />} onClick={() => download("isdoc")}>
          Stáhnout ISDOC
        </Button>
      )}
      {error && <Alert severity="error">{error}</Alert>}
    </>
  );
}
