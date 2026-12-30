import { useState, useEffect } from "react";
import { Link } from "react-router";
import { Alert, Button, Paper, LinearProgress, Chip } from "@mui/material";
import Upload from "@mui/icons-material/CloudUploadOutlined";
import { api } from "./state.js";
import type { Context } from "./Workspace.js";
import { errorText } from "./messages.js";
import { useWork } from "./WorkSession.js";
const phases: Record<string, string> = {
  uploading: "Nahrávání",
  queued: "Ve frontě",
  running: "Zpracovává se",
  done: "Zpracováno",
  failed: "Chyba",
  cancelled: "Zastaveno",
};
const open = (phase: string) => ["uploading", "queued", "running"].includes(phase);
export function Imports({ context, source }: { context: Context; source: string }) {
  const { scope, root, workspace } = context;
  const active = useWork();
  const [poll, watch] = useState(false);
  const { currentData: jobs, error } = api.useImportsQuery(scope, {
    pollingInterval: poll ? 1700 : 0,
    refetchOnMountOrArgChange: true,
  });
  useEffect(() => watch(!!jobs?.some((j) => open(j.phase))), [jobs]);
  const [queue, { isLoading }] = api.useQueueMutation();
  const [progress, set] = useState<number>();
  const [problem, fail] = useState("");
  const [used, done] = useState(false);
  const writable = workspace.role !== "reader" && !active.id;
  async function upload(file?: File) {
    fail("");
    set(0);
    try {
      const id = crypto.randomUUID();
      if (!file) {
        await queue({ scope, data: { type: "source", id, document: source } }).unwrap();
        done(true);
        return;
      }
      if (file.size > 512 * 1024 * 1024 || !file.size || !/[.](xml|jsonl|ndjson)$/i.test(file.name)) {
        fail("Vyberte soubor XML nebo JSONL do 512 MB");
        return;
      }
      await queue({ scope, data: { type: "start", id, name: file.name, size: file.size } }).unwrap();
      for (let offset = 0; offset < file.size; ) {
        const blob = file.slice(offset, offset + 262144);
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(reader.error);
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.readAsDataURL(blob);
        });
        const result = await queue({ scope, data: { type: "chunk", id, offset, base64 } }).unwrap();
        offset = result.loaded;
        set((100 * offset) / file.size);
      }
    } catch (e) {
      fail(errorText(e));
    } finally {
      set(undefined);
    }
  }
  return (
    <div className="stack">
      {writable && (
        <Paper variant="outlined" className="pad stack">
          <h2>Připravit návrhy z importu</h2>
          <p>
            POHODA XML načte hlavičky faktur a objednávek jako podklady. JSONL přijímá dávky změn. Po nahrání můžete
            stránku opustit. Změny čekají na kontrolu.
          </p>
          <div>
            {source && !used ? (
              <Button disabled={isLoading} onClick={() => void upload()} variant="contained">
                Zpracovat vybraný podklad
              </Button>
            ) : (
              <Button component="label" disabled={progress !== undefined} variant="contained" startIcon={<Upload />}>
                Nahrát soubor
                <input
                  hidden
                  type="file"
                  accept=".xml,.jsonl,.ndjson"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void upload(f);
                    e.target.value = "";
                  }}
                />
              </Button>
            )}
          </div>
          {progress !== undefined && <LinearProgress variant="determinate" value={progress} />}
        </Paper>
      )}
      {(problem || error) && <Alert severity="error">{problem || errorText(error)}</Alert>}
      {jobs?.map((j) => (
        <Paper className="pad stack" variant="outlined" key={j.id}>
          <div className="row">
            <h3>{j.name}</h3>
            <Chip size="small" label={phases[j.phase]} />
          </div>
          {open(j.phase) && (
            <LinearProgress
              variant={j.phase === "uploading" ? "determinate" : "indeterminate"}
              value={(100 * j.loaded) / j.size}
            />
          )}
          <p>
            {new Date(j.time).toLocaleString("cs-CZ")} · Zpracováno {j.processed} · Návrhy {j.created} · Duplicity{" "}
            {j.duplicates} · Chyby {j.errors}
          </p>
          {!!j.problems.length && (
            <details>
              <summary>Chyby importu</summary>
              {j.problems.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </details>
          )}
          <div className="row">
            <Button component={Link} to={root + "/task?job=" + j.id} disabled={!j.created}>
              Zkontrolovat návrhy
            </Button>
            {j.loaded === j.size && !j.sourceRemoved && (
              <Button component="a" href={"/api/companies/" + scope.company + "/imports/" + j.id + "/source"}>
                Originál
              </Button>
            )}
            {writable && open(j.phase) && (
              <Button
                color="error"
                onClick={async () => {
                  const result = await queue({ scope, data: { type: "cancel", id: j.id } });
                  if (result.error) fail(errorText(result.error));
                }}
              >
                Zastavit
              </Button>
            )}
          </div>
        </Paper>
      ))}
    </div>
  );
}
