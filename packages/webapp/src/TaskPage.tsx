import { Tasks } from "./Tasks.js";
import { useMemo, useState } from "react";
import { Link, Navigate, useLocation, useOutletContext, useNavigate, useParams, useSearchParams } from "react-router";
import { Alert, Box, Button, Chip, IconButton, LinearProgress, Paper, TextField } from "@mui/material";
import { styled } from "@mui/material/styles";
import Arrow from "@mui/icons-material/ArrowForward";
import Back from "@mui/icons-material/ArrowBack";
import Delete from "@mui/icons-material/DeleteOutline";
import History from "@mui/icons-material/History";
import Draft from "@mui/icons-material/EditNote";
import Check from "@mui/icons-material/Done";
import { ChangeSet, type Effect, type WorkOperation } from "@open-accounting/ontology";
import type { WorkDetail, WorkAction, WorkHeader } from "@open-accounting/cloud";
import { Heading, type Context } from "./Workspace.js";
import { PageTitle } from "./layout.js";
import { useWork } from "./WorkSession.js";
import { useAppDispatch, api } from "./state.js";
import { errorText, validationText } from "./messages.js";
import { docLabel } from "./EvidenceView.js";
import { Imports } from "./Imports.js";
import { ordersEnabled, segments } from "./paths.js";

const phases = {
  draft: "Rozpracováno",
  review: "Ke kontrole",
  committed: "Provedeno",
  discarded: "Zahozeno",
  stale: "Změněno",
};
const kinds: Record<string, string> = {
  company: "Údaje subjektu",
  agent: "Oprávnění agenta",
  file: "Příloha",
  import: "Zahájení importu",
  cancel: "Zastavení importu",
  contact: "Kontakt",
  "contact-comment": "Komentář ke kontaktu",
  settings: "Nastavení",
  upload: "Přidání souboru",
  capture: "Nový podklad",
  revise: "Úprava podkladu",
  correct: "Oprava údajů podkladu",
  review: "Stav podkladu",
  register: "Obchodní událost",
  generate: "Vytvoření dokumentu",
  link: "Propojení",
  unlink: "Odpojení",
  propose: "Návrh vazby",
  decide: "Posouzení vazby",
  issue: "Vydaná faktura",
  "invoice-update": "Úprava faktury",
  "invoice-delete": "Odstranění faktury",
  receive: "Přijatá faktura",
  settle: "Úhrada",
  advance: "Zálohová faktura",
  document: "Doklad",
  invoice: "Vazba na plnění",
};
const stamp = (time: number) =>
  new Date(time).toLocaleString("cs-CZ", {
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const label = (row: WorkHeader) =>
  row.subjectLabel === undefined
    ? row.title
    : [Object.hasOwn(kinds, row.title) ? kinds[row.title] : row.title, row.subjectLabel].filter(Boolean).join(" · ");
const by = (r: WorkHeader) =>
  [r.actor.type === "agent" ? "Agent" : r.actor.type === "import" ? "Import" : "", r.actor.name]
    .filter(Boolean)
    .join(" · ");

export function TaskPage() {
  const context = useOutletContext<Context>();
  const { root, scope } = context;
  const { state } = useLocation();
  const { changeId, taskId: segment } = useParams();
  const taskId = segment === "imports" ? undefined : segment;
  const [params] = useSearchParams();
  const path = root + "/task";
  const session = useWork();
  const phase =
    segment === "imports"
      ? "imports"
      : params.get("phase") === "committed"
        ? "committed"
        : params.get("phase") === "discarded"
          ? "discarded"
          : params.get("phase") === "open" || params.has("job")
            ? "open"
            : "tasks";
  const source = params.get("source") ?? "";
  const job = params.get("job") ?? "";
  const page = Math.max(0, Number(params.get("page")) || 0);
  const revision = Number(params.get("revision")) || undefined;
  const view = !!changeId && changeId !== "new";
  const list = api.useWorkListQuery(
    { scope, phase, page, job: job || undefined },
    { skip: phase === "tasks" || phase === "imports" || !!changeId, refetchOnMountOrArgChange: true },
  );
  const current = api.useWorkDetailQuery(
    { scope, id: changeId ?? "", revision },
    { skip: !view, refetchOnMountOrArgChange: true },
  );
  const pageUrl = (p: number) =>
    path + "?phase=" + phase + "&page=" + p + (job ? "&job=" + encodeURIComponent(job) : "");
  const [update, { isLoading }] = api.useUpdateWorkMutation();
  const [error, fail] = useState("");
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  async function run(data: WorkAction) {
    fail("");
    try {
      const value = await update({ scope, data }).unwrap();
      if (data.type === "commit" || data.type === "discard" || data.type === "submit") {
        if (session.id === data.id) session.activate("");
      } else if (data.type === "start") session.activate(data.id);
      dispatch(api.util.upsertQueryEntries([{ endpointName: "workDetail", arg: { scope, id: data.id }, value }]));
      void navigate(path + "/changes/" + data.id, { replace: data.type === "start" });
      return true;
    } catch (e) {
      fail(errorText(e));
      return false;
    }
  }
  if (changeId === "new")
    return <Navigate replace to={{ pathname: path, search: source ? "?source=" + encodeURIComponent(source) : "" }} />;
  const problem =
    error || (current.error && view ? errorText(current.error) : list.error && !view ? errorText(list.error) : "");
  return (
    <>
      <Heading page="task" />
      <Desk data-view="task">
        {taskId || view || phase !== "tasks" ? (
          <Button
            sx={{ alignSelf: "flex-start" }}
            startIcon={<Back />}
            component={Link}
            to={{ pathname: path, search: taskId ? state?.taskList : undefined }}
          >
            Na seznam
          </Button>
        ) : (
          <PageTitle>Úkoly</PageTitle>
        )}
        {problem && (
          <Alert
            severity="error"
            onClose={() => fail("")}
            action={
              view ? (
                <Button
                  onClick={() => {
                    fail("");
                    void current.refetch();
                  }}
                >
                  Načíst změny
                </Button>
              ) : undefined
            }
          >
            {problem}
          </Alert>
        )}
        {view ? (
          current.currentData ? (
            <Review
              key={changeId + "-" + current.currentData.work.revision}
              context={context}
              detail={current.currentData}
              busy={isLoading}
              run={run}
              historical={!!revision}
            />
          ) : (
            !current.error && <LinearProgress />
          )
        ) : phase === "tasks" ? (
          <Tasks key={taskId ?? source} context={context} id={taskId} source={source} start={run} busy={isLoading} />
        ) : phase === "imports" ? (
          <Imports context={context} source={source} />
        ) : (
          <>
            {job && (
              <div className="row">
                Filtrovaný import
                <Button component={Link} to={path + "?phase=" + phase}>
                  Zrušit filtr
                </Button>
              </div>
            )}
            {list.currentData ? (
              <Paper variant="outlined" className="queue">
                {list.currentData.rows.map((row) => (
                  <Link className="item" key={row.id} to={path + "/changes/" + row.id}>
                    <span className="tile">{row.phase === "committed" ? <History /> : <Draft />}</span>
                    <div>
                      <strong>{label(row)}</strong>
                      <small>
                        {by(row)} · {stamp(row.time)}
                      </small>
                    </div>
                    <Chip
                      label={phases[row.phase]}
                      size="small"
                      color={row.phase === "review" ? "primary" : "default"}
                      variant="outlined"
                    />
                    <Arrow fontSize="small" />
                  </Link>
                ))}
                {!list.currentData.rows.length && (
                  <div className="empty">
                    <Draft />
                    <h2>{phase === "open" ? "Žádná rozpracovaná práce" : "Žádné změny"}</h2>
                    <p>{phase === "open" ? "Související změny můžete připravit společně a potvrdit najednou." : ""}</p>
                  </div>
                )}
                {list.currentData.count > 25 && (
                  <div className="row pad">
                    <Button disabled={!page} component={Link} to={pageUrl(page - 1)}>
                      Předchozí
                    </Button>
                    {page + 1} / {Math.ceil(list.currentData.count / 25)}
                    <Button
                      disabled={list.currentData.count <= (page + 1) * 25}
                      component={Link}
                      to={pageUrl(page + 1)}
                    >
                      Další
                    </Button>
                  </div>
                )}
              </Paper>
            ) : (
              !list.error && <LinearProgress />
            )}
          </>
        )}
      </Desk>
    </>
  );
}
type Run = (a: WorkAction) => Promise<boolean>;
function Review({
  context,
  detail,
  busy,
  run,
  historical,
}: {
  context: Context;
  detail: WorkDetail;
  busy: boolean;
  run: Run;
  historical: boolean;
}) {
  const { work: w } = detail;
  const {
    root,
    workspace: { role },
  } = context;
  const { change, author, job, line } = w.snapshot;
  const active = useWork();
  const { currentData: library } = api.useEvidenceQuery(context.scope, { skip: change.sources.length === 0 });
  const path = root + "/task/changes/" + w.id;
  const editable =
    !historical &&
    role !== "reader" &&
    (w.phase === "draft" || w.phase === "review" || w.phase === "stale") &&
    (!active.id || active.id === w.id);
  const [reject, discard] = useState(false);
  const [reason, explain] = useState("");
  const [raw, setRaw] = useState<string | null>(null);
  const [invalid, warn] = useState("");
  const effects = w.snapshot.preview?.effects ?? detail.preview?.effects ?? [];
  const indexed = useMemo(() => new Map(change.operations.map((op) => [op.id, op])), [change]);
  const submit = (type: "discard" | "commit" | "submit" | "refresh") =>
    run({ id: w.id, revision: w.revision, type, reason: reason.trim() || undefined });
  const revise = (data: ChangeSet) => run({ type: "replace", change: data, revision: w.revision, id: w.id });
  const valid = !!detail.projection;
  const open = active.id === w.id;
  return (
    <div className="columns">
      <div className="stack">
        <Paper className="pad stack" variant="outlined">
          <div className="row">
            <h2>{label(w)}</h2>
            <Chip size="small" label={phases[w.phase]} />
          </div>
          <p>
            {author.type === "agent" ? "Agent · " : author.type === "import" ? "Import · " : ""}
            {author.name} · {stamp(w.time)} · verze {w.revision}
          </p>
          {w.snapshot.task && <Link to={root + "/task/" + w.snapshot.task}>Zpět na úkol</Link>}
          {job && !detail.sourceRemoved && (
            <a href={"/api/companies/" + context.scope.company + "/imports/" + job + "/source"}>
              Původní soubor · záznam {line}
            </a>
          )}
          {w.snapshot.automatic && <Alert severity="info">Automatické potvrzení podle oprávnění agenta</Alert>}
          {w.snapshot.reason && (
            <p>
              {w.snapshot.reason === "not-selected-on-task-completion"
                ? "Návrh nebyl přijat při uzavření úkolu."
                : w.snapshot.reason}
            </p>
          )}
          {change.sources.length > 0 && library && (
            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
              {change.sources.map((s) => {
                const doc = library.documents.find((d) => d.id === s);
                if (!doc || doc.status === "archived")
                  return <Chip key={s} label="Odstraněný podklad" size="small" variant="outlined" />;
                return (
                  <Chip
                    key={s}
                    component={Link}
                    clickable
                    to={root + "/inbox/" + s}
                    label={docLabel(doc, library)}
                    size="small"
                    variant="outlined"
                    color="primary"
                  />
                );
              })}
            </Box>
          )}
          {historical && (
            <Button component={Link} to={path}>
              Aktuální verze
            </Button>
          )}
          {editable && open && (
            <div className="row">
              {[
                ["Podklady", "inbox"],
                ...(ordersEnabled ? [["Objednávky", "orders"]] : []),
                ["Kontakty", "contacts"],
                ["Vydat fakturu", segments.invoice + "/new"],
                ["Přijmout fakturu", segments.purchase + "/new"],
              ].map(([label, p]) => (
                <Button size="small" variant="outlined" key={p} component={Link} to={root + "/" + p}>
                  {label}
                </Button>
              ))}
            </div>
          )}
          {editable && !open && valid && (
            <div>
              <Button variant="outlined" onClick={() => active.activate(w.id)}>
                Pokračovat v návrhu
              </Button>
            </div>
          )}
          {detail.issues?.map((issue, i) => (
            <Alert severity="error" key={i}>
              {validationText(issue.code)} · {issue.pointer}
            </Alert>
          ))}
          {detail.changed && (
            <Alert severity="warning">
              {w.snapshot.preview
                ? "Podklady se změnily. Původní náhled zůstane v historii."
                : "Před potvrzením uložte aktuální náhled importu."}
            </Alert>
          )}
        </Paper>
        <Paper className="pad stack" variant="outlined">
          <div className="row">
            <h2>
              {w.phase === "committed" ? "Provedené změny" : "Navrhované změny"} · {effects.length}
            </h2>
            {editable && raw === null && (
              <Button onClick={() => setRaw(JSON.stringify(change, null, 2))}>Upravit JSON</Button>
            )}
          </div>
          {raw !== null ? (
            <>
              <TextField
                label="Návrh změn"
                multiline
                minRows={6}
                maxRows={20}
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                sx={{ "& textarea": { fontFamily: "monospace", fontSize: 13 } }}
              />
              {invalid && <Alert severity="error">{invalid}</Alert>}
              <div className="row">
                <Button onClick={() => setRaw(null)}>Zrušit</Button>
                <Button
                  disabled={busy}
                  onClick={() => {
                    try {
                      const parsed = ChangeSet.safeParse(JSON.parse(raw));
                      if (parsed.success) void revise(parsed.data);
                      else warn("Zkontrolujte hodnotu · " + parsed.error.issues[0]?.path.join("/"));
                    } catch {
                      warn("Neplatný JSON");
                    }
                  }}
                >
                  Uložit verzi
                </Button>
              </div>
            </>
          ) : (
            <>
              {!effects.length && (
                <p>{detail.issues ? "Opravte vstupní údaje" : "Otevřete agendu a uložte první změnu do návrhu"}</p>
              )}
              {(detail.changed ? detail.preview!.effects : effects).map((effect, i) => (
                <Impact
                  key={i}
                  effect={effect}
                  op={indexed.get(effect.operation)}
                  remove={
                    editable && valid && indexed.has(effect.operation) && !busy
                      ? () =>
                          void revise({
                            ...change,
                            operations: change.operations.filter((o) => o.id !== effect.operation),
                          })
                      : undefined
                  }
                />
              ))}
            </>
          )}
        </Paper>
        {editable && raw === null && (
          <Paper variant="outlined" className="pad stack">
            {reject ? (
              <>
                <TextField label="Důvod zahození" value={reason} onChange={(e) => explain(e.target.value)} />
                <div className="row">
                  <Button onClick={() => discard(false)}>Zpět</Button>
                  <Button color="error" disabled={busy} onClick={() => void submit("discard")}>
                    Zahodit návrh
                  </Button>
                </div>
              </>
            ) : (
              <div className="row">
                <Button color="error" disabled={busy} onClick={() => discard(true)}>
                  Zahodit
                </Button>
                {detail.changed ? (
                  <Button disabled={busy} variant="contained" onClick={() => void submit("refresh")}>
                    Uložit nový náhled
                  </Button>
                ) : (
                  <>
                    {valid && w.phase === "draft" && (
                      <Button disabled={!w.count || busy} onClick={() => void submit("submit")}>
                        Předat ke kontrole
                      </Button>
                    )}
                    {w.snapshot.task ? (
                      <Button
                        component={Link}
                        to={root + "/task/" + w.snapshot.task}
                        onClick={() => {
                          if (open) active.activate("");
                        }}
                        variant="contained"
                      >
                        Přejít na úkol
                      </Button>
                    ) : (
                      <Button
                        variant="contained"
                        startIcon={<Check />}
                        disabled={busy || !valid || !w.count}
                        onClick={() => void submit("commit")}
                      >
                        Potvrdit změny
                      </Button>
                    )}
                  </>
                )}
              </div>
            )}
          </Paper>
        )}
      </div>
      <Paper variant="outlined" className="pad stack">
        <h3>Historie práce</h3>
        {detail.history.map((h) => (
          <Link
            key={h.revision}
            to={path + (h.revision === detail.history[0].revision ? "" : "?revision=" + h.revision)}
            className="version"
            aria-current={h.revision === w.revision ? "page" : undefined}
          >
            <strong>
              {h.revision} · {phases[h.phase]}
            </strong>
            <small title={h.actor.user}>{by(h)}</small>
            <small>{stamp(h.time)}</small>
          </Link>
        ))}
      </Paper>
    </div>
  );
}
function Impact({ effect, op, remove }: { effect: Effect; op?: WorkOperation; remove?: () => void }) {
  const obj = effect.after as Record<string, unknown> | null;
  const data = (obj?.record ?? obj?.event ?? obj?.file ?? obj?.document ?? obj) as Record<string, unknown> | null;
  const item = data?.data as Record<string, unknown> | undefined;
  const title = String(data?.name ?? data?.number ?? item?.number ?? data?.description ?? "");
  const changedContact = effect.kind === "contact" ? (effect.after as Record<string, string>) : null;
  const previous = effect.before as Record<string, string> | null;
  const fields = { name: "Název", seat: "Sídlo", ico: "IČO", dic: "DIČ", email: "E-mail" };
  const tax = data?.tax as { gross?: string; vat?: string } | undefined;
  const payable = data?.supplierTotal ?? (data?.claim as { original?: string } | undefined)?.original ?? tax?.gross;
  return (
    <div className="impact">
      <div className="row">
        <strong>
          {kinds[effect.kind] ?? effect.kind}
          {title ? " · " + title : ""}
        </strong>
        {tax && (
          <b>
            {String(payable)} Kč · DPH {tax.vat} Kč
          </b>
        )}
        {remove && (
          <IconButton aria-label="Odebrat krok" onClick={remove}>
            <Delete fontSize="small" />
          </IconButton>
        )}
      </div>
      {changedContact && (
        <Box sx={{ display: "grid", gridTemplateColumns: "auto 1fr", columnGap: 1.75, rowGap: 0.25, fontSize: 13 }}>
          {Object.entries(fields)
            .filter(([k]) =>
              previous ? (previous[k] ?? "") !== (changedContact[k] ?? "") : k !== "name" && changedContact[k],
            )
            .map(([k, label]) => (
              <Box key={k} sx={{ display: "contents" }}>
                <span style={{ color: "#64718a" }}>{label}</span>
                <span>
                  {previous && (
                    <>
                      <del>{previous[k] || "—"}</del> →{" "}
                    </>
                  )}
                  {changedContact[k] || "—"}
                </span>
              </Box>
            ))}
        </Box>
      )}
      {op?.reason && (
        <p>
          {op.reason}
          {op.confidence !== undefined ? " · " + Math.round(op.confidence * 100) + " %" : ""}
        </p>
      )}
      <details>
        <summary>Podrobnosti změny</summary>
        <pre>
          {JSON.stringify({ před: effect.before, po: effect.after, vstupy: effect.inputs, operace: op }, null, 2)}
        </pre>
      </details>
    </div>
  );
}
export const Desk = styled("div")({
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  padding: "22px 30px 36px",
  display: "flex",
  flexDirection: "column",
  gap: 18,
  fontSize: 14,
  "& > *": { flexShrink: 0 },
  "& .row, & .item": { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" },
  "& .row > :first-child": { marginRight: "auto" },
  "& h2, & h3, & p": { margin: 0 },
  "& h2": { fontSize: 18 },
  "& h3": { fontSize: 16 },
  "& .stack": { display: "flex", flexDirection: "column", gap: 16, minWidth: 0 },
  "& .columns": {
    display: "grid",
    gridTemplateColumns: "minmax(0,1fr) minmax(210px,26%)",
    gap: 18,
    alignItems: "start",
  },
  "& .queue, & .pad": { borderRadius: 13, overflowWrap: "anywhere" },
  "& .pad": { padding: 22 },
  "& .queue": { overflow: "hidden" },
  "& .item": { textDecoration: "none", padding: "16px 21px", color: "inherit", flexWrap: "nowrap" },
  "& .item:hover,& .version:hover": { background: "#f7f7ff" },
  "& .item > div:first-of-type": { flex: 1, minWidth: 0 },
  "& .item strong,& small": { display: "block", textOverflow: "ellipsis", whiteSpace: "nowrap", overflow: "hidden" },
  "& small, & p": { color: "#63728b", fontSize: 13 },
  "& small": { marginTop: 3 },
  "& .item+.item, & .impact": { borderTop: "1px solid #e6e9f4" },
  "& .impact": { paddingTop: 14, display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: 8 },
  "& .tile": { background: "#eeedff", color: "#5146d9", padding: 9, display: "flex", borderRadius: 10 },
  "& .version": { padding: 10, borderRadius: 8, textDecoration: "none", color: "inherit", minWidth: 0 },
  "& .version[aria-current=page]": { background: "#f2f1ff", color: "#493cd1" },
  "& .empty": { padding: "56px 16px", textAlign: "center", display: "grid", justifyItems: "center", gap: 8 },
  "& .empty svg": { color: "#5548db", fontSize: 34 },
  "& summary": { cursor: "pointer", color: "#574ad4", fontSize: 13 },
  "& pre": {
    fontSize: 12,
    background: "#f7f8ff",
    padding: 13,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    maxHeight: 375,
    overflowY: "auto",
  },
  "@media(max-width:950px)": { "& .columns": { gridTemplateColumns: "minmax(0,1fr)" } },
  "@media(max-width:650px)": {
    padding: 12,
    "& .pad": { padding: 15 },
    "& .item": { padding: 12 },
    "& .item>svg": { display: "none" },
  },
});
