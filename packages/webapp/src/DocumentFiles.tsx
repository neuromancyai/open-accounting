import { useState, type ChangeEvent } from "react";
import { Alert, Button, LinearProgress, TextField } from "@mui/material";
import { styled } from "@mui/material/styles";
import AttachFile from "@mui/icons-material/AttachFile";
import FileUpload from "@mui/icons-material/FileUploadOutlined";
import Download from "@mui/icons-material/FileDownloadOutlined";
import { useOutletContext } from "react-router";
import type { Context } from "./Workspace.js";
import type { FileInfo, Upload, InvoiceExample } from "@open-accounting/cloud";
import { api, useAppDispatch, type Scope } from "./state.js";
import { errorText } from "./messages.js";

const Wrap = styled("div")({
  display: "flex",
  gap: 10,
  flexWrap: "wrap",
  alignItems: "center",
  minWidth: 0,
  "& .MuiButton-root": { fontSize: 13, minWidth: 0 },
  "& .file-name": { maxWidth: 230, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" },
  "& .MuiAlert-root": { width: "100%" },
  "& .MuiLinearProgress-root": { width: "100%" },
  "& .MuiTextField-root": { maxWidth: 340 },
});
export function toUpload(file: File): Promise<Upload> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, base64: String(reader.result).split(",")[1] });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
async function download(scope: Scope, file: FileInfo) {
  const res = await fetch("/api/companies/" + scope.company + "/files/" + file.id, {
    headers: { "x-accounting-user": scope.username },
  });
  if (!res.ok) throw new Error();
  saveBlob(await res.blob(), file.name);
}
function saveBlob(data: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(data);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
export function FilePicker({
  template = false,
  pick,
  label,
  busy,
}: {
  template?: boolean;
  pick: (file: File) => void;
  label: string;
  busy?: boolean;
}) {
  const [error, setError] = useState("");
  const limit = template ? 2 : 5;
  const choose = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > limit * 1024 * 1024 || !file.name.toLowerCase().endsWith(template ? ".zip" : ".pdf")) {
      setError("Vyberte " + (template ? "ZIP" : "PDF") + " do " + limit + " MB");
      return;
    }
    setError("");
    pick(file);
  };
  return (
    <>
      <Button
        variant="outlined"
        size="small"
        component="label"
        disabled={busy}
        startIcon={template ? <FileUpload /> : <AttachFile />}
      >
        {label}
        <input
          type="file"
          hidden
          accept={template ? ".zip,application/zip" : ".pdf,application/pdf"}
          onChange={choose}
        />
      </Button>
      {error && <Alert severity="error">{error}</Alert>}
    </>
  );
}
export function Files({
  source,
  selected,
  onUploaded,
}: {
  source: string | null;
  selected?: string;
  onUploaded?: (id: string) => void;
}) {
  const { scope, workspace } = useOutletContext<Context>();
  const files = workspace.files.filter((f) => f.source === source);
  const dispatch = useAppDispatch();
  const [upload] = api.useUploadMutation({ selectFromResult: () => ({}) });
  const [message, setMessage] = useState("");
  const [busy, work] = useState(false);
  const save = async (file: File) => {
    work(true);
    setMessage("");
    try {
      const ws = await upload({ scope, data: { source, upload: await toUpload(file) } }).unwrap();
      dispatch(api.util.upsertQueryEntries([{ endpointName: "workspace", arg: scope, value: ws }]));
      onUploaded?.(ws.files.at(-1)!.id);
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      work(false);
    }
  };
  const template = source === null;
  return (
    <Wrap>
      {template && (
        <Button component="a" href="/api/templates/example.zip" startIcon={<Download />}>
          Stáhnout vzor ZIP
        </Button>
      )}
      {workspace.role !== "reader" && (
        <FilePicker
          template={template}
          busy={busy}
          pick={save}
          label={template ? "Nahrát šablonu ZIP" : "Připojit PDF"}
        />
      )}
      {busy && <LinearProgress />}
      {files
        .filter((f) => !template || f.id === selected)
        .map((f) => (
          <Button
            key={f.id}
            title={f.name}
            startIcon={<Download />}
            onClick={() => void download(scope, f).catch(() => setMessage("Soubor se nepodařilo stáhnout"))}
          >
            <span className="file-name">{f.name}</span>
          </Button>
        ))}
      {message && <Alert severity="error">{message}</Alert>}
    </Wrap>
  );
}
export function TemplateSelect({ value, choose }: { value: string; choose: (id: string) => void }) {
  const { workspace } = useOutletContext<Context>();
  const templates = workspace.files.filter((f) => f.source === null);
  if (!templates.length) return null;
  return (
    <TextField
      select
      label="Šablona faktury"
      value={value}
      onChange={(e) => choose(e.target.value)}
      slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
    >
      <option value="">Vestavěná šablona</option>
      {templates.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
    </TextField>
  );
}
const Frame = styled("iframe")({ width: "100%", height: "68vh", border: 0, background: "#fff" });
export function TemplatePreview({
  id,
  invoice,
  previewOnly = false,
}: {
  id: string;
  invoice: string | InvoiceExample;
  previewOnly?: boolean;
}) {
  const { scope } = useOutletContext<Context>();
  const { currentData: current, data, error } = api.useRenderTemplateQuery({ scope, template: id, invoice });
  // Only edits to a sample keep its preceding frame while the next render is in flight.
  const currentData = typeof invoice === "string" ? current : data;
  if (error) return <Alert severity="error">{errorText(error)}</Alert>;
  if (!currentData) return <LinearProgress />;
  const page = (nonce: string) => {
    const meta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">`;
    return `<!doctype html><html lang="cs"><head><meta charset="UTF-8">${meta}<meta name="viewport" content="width=device-width, initial-scale=1"><title>Faktura</title><style nonce="${nonce}">${currentData.css}</style></head><body>${currentData.body}</body></html>`;
  };
  const save = () => {
    const contents = new Blob([page(crypto.randomUUID())], { type: "text/html;charset=utf-8" });
    if (typeof invoice !== "string") return;
    saveBlob(contents, invoice.replace(/[^\p{L}\p{N}._-]/gu, "-") + ".html");
  };
  return (
    <>
      {!previewOnly && typeof invoice === "string" && (
        <Button startIcon={<Download />} data-action="download-html" onClick={save}>
          Stáhnout HTML
        </Button>
      )}
      <Frame
        title="Vlastní šablona"
        aria-busy={!current}
        data-preview={previewOnly || undefined}
        sandbox=""
        referrerPolicy="no-referrer"
        srcDoc={page(document.querySelector<HTMLMetaElement>('meta[name="style-nonce"]')!.content)}
      />
    </>
  );
}
