import { useWork } from "./WorkSession.js";
import { useEffect, useId, useRef, useState } from "react";
import { Alert, Button, LinearProgress } from "@mui/material";
import { styled } from "@mui/material/styles";
import AttachFile from "@mui/icons-material/AttachFile";
import UploadIcon from "@mui/icons-material/CloudUploadOutlined";
import Download from "@mui/icons-material/FileDownloadOutlined";
import { useOutletContext } from "react-router";
import type { Context } from "./Workspace.js";
import type { FileInfo, Upload } from "@open-accounting/cloud";
import type { Invoice } from "@open-accounting/ontology";
import { isBuiltin } from "@open-accounting/render/themes";
import { api, useAppDispatch, type Scope } from "./state.js";
import { errorText } from "./messages.js";
import { DropZone, useFileDrop } from "./FileDropZone.js";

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
type FileRef = Pick<FileInfo, "id" | "name">;

async function fetchFile(scope: Scope, file: FileRef) {
  const res = await fetch("/api/companies/" + scope.company + "/files/" + file.id, {
    headers: { "x-accounting-user": scope.username },
  });
  if (!res.ok) throw new Error();
  return res.blob();
}

export async function download(scope: Scope, file: FileRef) {
  saveBlob(await fetchFile(scope, file), file.name);
}

// A blob opened in a tab shares the app's origin. Never render uploaded markup or scripts.
const previews = new Map([
  ["pdf", "application/pdf"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["png", "image/png"],
  ["apng", "image/apng"],
  ["gif", "image/gif"],
  ["webp", "image/webp"],
  ["avif", "image/avif"],
  ["bmp", "image/bmp"],
  ["txt", "text/plain"],
  ["json", "text/plain"],
  ["mp3", "audio/mpeg"],
  ["wav", "audio/wav"],
  ["ogg", "audio/ogg"],
  ["mp4", "video/mp4"],
  ["webm", "video/webm"],
]);

export function previewType(name: string) {
  const extension = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return name.includes(".") ? previews.get(extension) : undefined;
}

async function matchesPreview(file: Blob, type: string) {
  if (type === "text/plain") {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    return !text.includes("\0");
  }
  const { fileTypeFromBlob } = await import("file-type");
  const detected = await fileTypeFromBlob(file);
  return detected?.mime === type || (type === "image/png" && detected?.mime === "image/apng");
}

export async function openEvidenceFile(scope: Scope, file: FileRef) {
  const type = previewType(file.name);
  if (!type || (type === "application/pdf" && navigator.pdfViewerEnabled === false)) return download(scope, file);
  if (/^(audio|video)\//.test(type) && !document.createElement("video").canPlayType(type)) return download(scope, file);

  // Open during the click, before the authenticated request consumes the user gesture.
  const tab = window.open("about:blank", "_blank");
  if (!tab) return download(scope, file);
  tab.opener = null;
  tab.document.title = file.name;
  try {
    const data = await fetchFile(scope, file);
    const matches = await matchesPreview(data, type).catch(() => false);
    if (tab.closed) return;
    if (!matches) {
      tab.close();
      return saveBlob(data, file.name);
    }
    const mime = type === "text/plain" ? "text/plain;charset=utf-8" : type;
    const url = URL.createObjectURL(data.slice(0, data.size, mime));
    tab.location.replace(url);
    const release = window.setInterval(() => {
      if (!tab.closed) return;
      window.clearInterval(release);
      URL.revokeObjectURL(url);
    }, 5000);
  } catch (error) {
    tab.close();
    throw error;
  }
}
export function saveBlob(data: Blob, name: string) {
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
  const input = useRef<HTMLInputElement>(null);
  const limit = template ? 2 : 5;
  const choose = (files: File[]) => {
    const [file] = files;
    if (!file || busy) return;
    if (files.length > 1) {
      setError("Vyberte jen jeden soubor ZIP");
      return;
    }
    if (file.size > limit * 1024 * 1024 || !file.name.toLowerCase().endsWith(template ? ".zip" : ".pdf")) {
      setError("Vyberte " + (template ? "ZIP" : "PDF") + " do " + limit + " MB");
      return;
    }
    setError("");
    pick(file);
  };
  const { dragging, handlers } = useFileDrop(template && !busy, choose);
  const browse = () => input.current?.click();
  return (
    <>
      {template ? (
        <DropZone type="button" className="template-drop" disabled={busy} data-dragging={dragging}
          aria-label={label} onClick={browse} {...handlers}>
          <UploadIcon />
          <strong>{label}</strong>
          <span>nebo sem přetáhněte ZIP</span>
        </DropZone>
      ) : (
        <Button type="button" variant="outlined" size="small" disabled={busy} startIcon={<AttachFile />} onClick={browse}>
          {label}
        </Button>
      )}
      <input
        ref={input}
        type="file"
        hidden
        disabled={busy}
        accept={template ? ".zip,application/zip" : ".pdf,application/pdf"}
        onChange={(event) => {
          choose(Array.from(event.currentTarget.files ?? []));
          event.currentTarget.value = "";
        }}
      />
      {error && <Alert severity="error">{error}</Alert>}
    </>
  );
}
export function Files({
  source,
  onUploaded,
}: {
  source: string | null;
  onUploaded?: (id: string) => void;
}) {
  const { scope, workspace } = useOutletContext<Context>();
  const session = useWork();
  const files = source === null ? [] : workspace.files.filter((f) => f.source === source);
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
      {!session.id && workspace.role !== "reader" && (
        <FilePicker
          template={template}
          busy={busy}
          pick={save}
          label={template ? "Nahrát šablonu" : "Připojit PDF"}
        />
      )}
      {busy && <LinearProgress />}
      {files.map((f) => (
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

export function templateUrl(scope: Scope, templateId: string, resource: "preview.html" | "preview.pdf" | "download.zip") {
  return `/api/companies/${encodeURIComponent(scope.company)}/templates/${encodeURIComponent(templateId)}/${resource}`;
}

const Preview = styled("div")({
  position: "relative",
  "& .MuiLinearProgress-root": { position: "absolute", inset: "0 0 auto" },
});
const Frame = styled("iframe")({ display: "block", width: "100%", height: "68vh", border: 0, background: "#fff" });
export function TemplatePreview({ invoice, template, remaining, draft, debounce = false }: {
  invoice: Invoice;
  template: string;
  remaining?: string;
  draft?: boolean;
  debounce?: boolean;
}) {
  const { scope } = useOutletContext<Context>();
  const name = "preview-" + useId();
  const form = useRef<HTMLFormElement>(null);
  const [loading, setLoading] = useState(false);
  const url = templateUrl(scope, template, "preview.html");
  const data = JSON.stringify({ invoice, remaining, draft });

  // Debounce edits to the gallery sample, but load saved invoices immediately.
  useEffect(() => {
    const timer = setTimeout(() => {
      setLoading(true);
      form.current?.submit();
    }, debounce ? 300 : 0);
    return () => clearTimeout(timer);
  }, [url, data, debounce]);
  return (
    <Preview aria-busy={loading}>
      {loading && <LinearProgress aria-label="Příprava náhledu" />}
      <Frame
        name={name}
        data-layout={isBuiltin(template) ? template : undefined}
        title={isBuiltin(template) ? "Náhled faktury" : "Vlastní šablona"}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        onLoad={() => setLoading(false)}
      />
      <form ref={form} hidden method="post" acceptCharset="UTF-8" target={name} action={url}>
        <input type="hidden" name="data" value={data} />
      </form>
    </Preview>
  );
}
