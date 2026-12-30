import { useWork } from "./WorkSession.js";
import { memo, useState, useMemo, useRef, useEffect, useId, type ReactNode } from "react";
import { get, useForm, useFieldArray, useController } from "react-hook-form";
import { formDefaults, observationRules, DocumentTypeField, ObservationFields, ObservationLines } from "./ObservationFields.js";
import { useRecognitionReview } from "./useRecognitionReview.js";
import { RecognitionDialog } from "./RecognitionWarning.js";
import { Link, useBeforeUnload, useBlocker, useLocation, useNavigate, useSearchParams } from "react-router";
import {
  Alert,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  IconButton,
  InputAdornment,
  LinearProgress,
  MenuItem,
  TextField,
  Tooltip,
} from "@mui/material";
import { styled } from "@mui/material/styles";
import Delete from "@mui/icons-material/DeleteOutline";
import Search from "@mui/icons-material/SearchRounded";
import AllTypes from "@mui/icons-material/FilterListOffRounded";
import Empty from "@mui/icons-material/InboxOutlined";
import AddTask from "@mui/icons-material/AddTaskRounded";
import Back from "@mui/icons-material/ArrowBackRounded";
import Upload from "@mui/icons-material/CloudUploadOutlined";
import Download from "@mui/icons-material/DownloadOutlined";
import OpenInNew from "@mui/icons-material/OpenInNewRounded";
import Print from "@mui/icons-material/PrintOutlined";
import {
  documentRows,
  compatible,
  correctObservation,
  evidenceUsage,
  EvidenceKind,
  observationLineLimit,
  type EvidenceDocument,
  type DocumentRow,
  Observation,
  type EvidenceUsage,
} from "@open-accounting/ontology";
import type { Library } from "@open-accounting/cloud";
import { api, useAppDispatch } from "./state.js";
import { border, theme } from "./theme.js";
import { DetailColumn as DocumentPage, DetailHeader as DocumentHeader } from "./DetailPage.styles.js";
import { LoaderButton } from "./LoaderButton.js";
import { PageTitle } from "./layout.js";
import { taskReference } from "./TaskTable.js";
import { ListFilter, ListStates, ListToolbar, ListTools } from "./ListToolbar.js";
import { DocumentTypeOption } from "./DocumentType.js";
import {
  DocumentIcon,
  DocumentTitle,
  differencesLabel,
  recognitionIndex,
  recognitionCaption,
  recognitionSearch,
  isPending,
  type Recognition,
} from "./EvidenceRecognition.js";
import { openEvidenceFile, previewType } from "./DocumentFiles.js";
import { DropZone, useFileDrop } from "./FileDropZone.js";
import { validationText } from "./messages.js";
import type { SectionHandle } from "./EvidenceSection.js";
import { EvidenceTimeline } from "./EvidenceTimeline.js";
import { EvidenceView, MasterDetail, labels, docLabel, targetLabel, Generated, type Desk } from "./EvidenceView.js";

const statuses = { all: "Všechny", pending: "Nepřiřazeno", sorted: "Přiřazeno" };
function UnassignedChip() {
  return (
    <Chip
      component="span"
      size="small"
      label={statuses.pending}
      sx={{
        height: 22,
        fontSize: 12,
        fontWeight: 500,
        color: "#885506",
        background: "#fff3d9",
        "@container (max-width: 560px)": { height: 18, fontSize: 11 },
      }}
    />
  );
}

const DocumentTypeFilter = memo(function DocumentTypeFilter({ kinds }: { kinds: EvidenceKind[] }) {
  const [params, setParams] = useSearchParams();
  const changeKinds = (selected: string[]) => {
    const next = new URLSearchParams(params);
    next.delete("kind");
    for (const kind of selected) next.append("kind", kind);
    setParams(next, { replace: true, flushSync: true });
  };
  const label = "Typ dokumentu";
  const caption = kinds.length > 1 ? `${label} (${kinds.length})` : kinds.length ? labels[kinds[0]] : label;
  return (
    <ListFilter name="documentType" label={label} multiple value={kinds} caption={caption} onChange={changeKinds}>
      <MenuItem value="">
        <AllTypes sx={{ fontSize: 19, color: "action.active" }} />
        Všechny typy
      </MenuItem>
      {EvidenceKind.options.map((kind) => (
        <MenuItem key={kind} value={kind}>
          <DocumentTypeOption kind={kind} selected={kinds.includes(kind)} />
        </MenuItem>
      ))}
    </ListFilter>
  );
});
const emptyLibrary: Library = { tasks: {}, imports: {}, recognition: {} };
const emptyObservation: Observation = { kind: "unknown" };
const normalized = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const SearchField = styled(TextField)({
  "& .MuiOutlinedInput-root": { borderRadius: 11, fontSize: 14, background: "white" },
  "& .MuiOutlinedInput-root:not(:hover, .Mui-focused) fieldset": { borderColor: theme.palette.divider },
  "& .MuiInputAdornment-root": { color: theme.palette.text.secondary },
  "& input::placeholder": { color: theme.palette.text.secondary, opacity: 1 },
});

const RecordFilter = styled("div")({
  padding: "8px 12px",
  overflowWrap: "anywhere",
  "@container (max-width: 720px)": { width: "100%" },
});

const Downloads = styled("div")({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
  gap: 8,
  "& .MuiButton-root": { minHeight: 40, overflowWrap: "anywhere" },
  "& a": { justifySelf: "end", fontSize: 13 },
});
const ActionBar = styled("span")({
  display: "flex",
  alignItems: "center",
  "& > span": { display: "flex" },
});
const EvidenceRow = styled("div")({
  display: "flex",
  alignItems: "center",
  "& + &": { borderTop: border },
  containerType: "inline-size",
  "&:hover, &:focus-within": { background: "#fafaff" },
  "&& .entry": { flex: 1, minWidth: 0, borderTop: 0, padding: "9px 12px 9px 18px", background: "transparent" },
  "&& .entry small": { marginTop: 2 },
  "& .row-tools": { display: "flex", alignItems: "center", gap: 12, marginRight: 14, flexShrink: 0 },
  "& .row-tools:empty": { display: "none" },
  "& .MuiIconButton-root": { width: 40, height: 40 },
  "@container (max-width: 560px)": {
    "&& .entry": {
      display: "grid",
      gridTemplateColumns: "37px minmax(0,1fr)",
      padding: "8px 8px 8px 12px",
      gap: "4px 9px",
    },
    "& .row-tools": { flexDirection: "column-reverse", gap: 0, marginRight: 8 },
    "& .MuiChip-root": { marginBottom: 4 },
  },
});
const EmptyMessage = styled("h3")({
  "&&": { fontSize: 13, fontWeight: 500, color: theme.palette.text.secondary },
});

const EvidenceActions = memo(function EvidenceActions({
  doc,
  desk,
  recognizing,
  canCreateTask,
  onRemoved,
}: {
  doc: EvidenceDocument;
  desk: Desk;
  recognizing: boolean;
  canCreateTask: boolean;
  onRemoved?: () => void;
}) {
  const { root, save, state, busy, readonly } = desk;
  const [removing, confirmRemoval] = useState(false);
  const dialogTitle = useId();
  if (readonly || doc.status === "archived") return null;
  const disabled = busy || recognizing;
  const actionHint = recognizing ? "Počkejte na dokončení rozpoznávání" : undefined;
  async function remove() {
    confirmRemoval(false);
    if (await save({ type: "review", document: doc.id, status: "archived" })) onRemoved?.();
  }
  return (
    <>
      <ActionBar role="group" aria-label="Akce podkladu">
        {canCreateTask && (
          <Tooltip title={actionHint ?? "Vytvořit úkol"} arrow>
            <span>
              <IconButton
                component={Link}
                to={root + "/task?source=" + doc.id}
                aria-label="Vytvořit úkol"
                disabled={disabled}
              >
                <AddTask fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        )}
        <Tooltip title={actionHint ?? "Odstranit podklad"} arrow>
          <span>
            <IconButton aria-label="Odstranit podklad" disabled={disabled} onClick={() => confirmRemoval(true)}>
              <Delete fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      </ActionBar>
      {removing && (
        <Dialog open onClose={() => confirmRemoval(false)} aria-labelledby={dialogTitle}>
          <DialogTitle id={dialogTitle}>Odstranit podklad?</DialogTitle>
          <DialogContent sx={{ overflowWrap: "anywhere" }}>
            Odstraníte podklad „{docLabel(doc, state)}“ a zrušíte všechny jeho vazby.
          </DialogContent>
          <DialogActions>
            <Button autoFocus onClick={() => confirmRemoval(false)}>
              Zrušit
            </Button>
            <Button color="error" disabled={disabled} onClick={() => void remove()}>
              Odstranit
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
});
export function Inbox() {
  return <EvidenceView page="inbox">{(desk) => <Queue desk={desk} />}</EvidenceView>;
}
function Queue({ desk }: { desk: Desk }) {
  const { root, state, item, readonly, busy, upload } = desk;
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const session = useWork();
  const fileInput = useRef<HTMLInputElement>(null);
  const canUpload = !readonly && !session.id;
  const { dragging, handlers } = useFileDrop(canUpload && !busy, upload);
  const [search, setSearch] = useState("");
  const [resetVersion, resetEditor] = useState(0);
  const path = root + "/inbox";
  const { currentData: library, error } = api.endpoints.library.useQueryState(desk.scope, {
    selectFromResult: ({ currentData, error }) => ({ currentData, error }),
  });
  const pending = useMemo(() => library && Object.values(library.recognition).some(isPending), [library]);
  const { refetch } = api.endpoints.library.useQuerySubscription(desk.scope, {
    pollingInterval: pending ? 3000 : 0,
    skipPollingIfUnfocused: true,
    refetchOnMountOrArgChange: true,
  });
  // Cloud projects an immutable transcription and any subsequent corrections together.
  // Refresh only when a file crosses the processing boundary, never on every poll.
  const finished = state.pendingFiles?.find((id) => {
    const view = library?.recognition[id];
    return view && !isPending(view);
  });
  useEffect(() => {
    if (!finished || busy) return;
    const options = { subscribe: false, forceRefetch: true };
    if (session.id) {
      void dispatch(api.endpoints.workDetail.initiate({ scope: desk.scope, id: session.id }, options));
    } else {
      void dispatch(api.endpoints.evidence.initiate(desk.scope, options));
    }
  }, [dispatch, desk.scope, finished, session.id, busy]);
  const usage = useMemo(() => evidenceUsage(state, library ?? emptyLibrary), [state, library]);
  const index = useMemo(() => recognitionIndex(state, library), [state, library]);
  const doc = state.documents.find((d) => d.id === item);
  const current = doc && index.recognition(doc);
  const used = item ? usage.get(item) : undefined;
  const requested = params.get("status");
  const tab = requested === "pending" || requested === "sorted" ? requested : "all";
  const record = params.get("record");
  const kinds = useMemo(() => {
    const selected = params.getAll("kind");
    return EvidenceKind.options.filter((kind) => selected.includes(kind));
  }, [params]);
  const queryString = (status: keyof typeof statuses, recordId?: string | null) => {
    const next = new URLSearchParams();
    if (recordId) next.set("record", recordId);
    else if (status !== "all") next.set("status", status);
    for (const kind of kinds) next.append("kind", kind);
    return next.size ? "?" + next : "";
  };
  const suffix = queryString(tab, record);
  const back = path + suffix;
  const backToList = () => {
    if (location.state?.inbox === back) void navigate(-1);
    else void navigate(back, { replace: true });
  };
  const records = useMemo(() => documentRows(desk.workspace.book), [desk.workspace.book]);
  const recordRow = record && records.find((r) => r.id === record);
  const files = useMemo(() => new Map(state.artifacts.map((f) => [f.id, f])), [state.artifacts]);
  const rows = useMemo(() => {
    if (item) return [];
    return (
      state.documents
        .filter((d) => d.status !== "archived")
        .map((d) => {
          const used = usage.get(d.id)!;
          const status: Exclude<keyof typeof statuses, "all"> = used.sorted ? "sorted" : "pending";
          const recognition = index.recognition(d);
          const fileName = files.get(d.files[0])?.name;
          const { kind, number } = d.data;
          const title = number ? labels[kind] + " " + number : kind === "unknown" && fileName ? fileName : labels[kind];
          const { lines, ...header } = d.data;
          const terms = normalized(
            [
              title,
              recognitionCaption(d.data),
              recognition?.label,
              labels[d.data.kind],
              ...Object.values(header),
              ...(lines ?? []).flatMap(Object.values),
              ...d.files.map((id) => files.get(id)?.name),
              ...recognitionSearch(d, state, library),
              ...used.tasks.map((t) => taskReference(t.number)),
              ...used.imports,
              ...used.changes.map((c) => c.title),
            ].join(" "),
          );
          return { d, status, title, fileName, used, terms, recognition };
        })
        .reverse()
    );
  }, [item, state, usage, library, index, files]);
  const query = normalized(search.trim());
  const { list, counts } = useMemo(() => {
    const counts = { all: 0, pending: 0, sorted: 0 };
    const list: typeof rows = [];
    for (const row of rows) {
      if ((kinds.length && !kinds.includes(row.d.data.kind)) || !row.terms.includes(query)) continue;
      if (record && !row.used.links.some((t) => t.type === "record" && t.id === record)) continue;
      counts[row.status]++;
      counts.all++;
      if (record || tab === "all" || row.status === tab) list.push(row);
    }
    return { list, counts };
  }, [rows, query, kinds, tab, record]);
  if (item)
    return (
      <Detail
        key={item + JSON.stringify([doc?.data, doc?.unresolved]) + resetVersion}
        discard={() => resetEditor((version) => version + 1)}
        records={records}
        doc={doc}
        used={used}
        library={library}
        desk={desk}
        onBack={backToList}
        current={current}
      >
        {doc?.files.map((id) => {
          const file = files.get(id);
          if (!file) return null;
          const owner = index.owner.get(id);
          return (
            <Downloads key={id}>
              <Button
                fullWidth
                variant="outlined"
                startIcon={previewType(file.name) ? <OpenInNew /> : <Download />}
                title={"SHA-256 · " + file.sha256}
                onClick={() =>
                  void openEvidenceFile(desk.scope, file).catch(() => desk.fail("Soubor se nepodařilo načíst"))
                }
              >
                {file.name}
              </Button>
              {owner && owner !== doc.id && (
                <Link to={path + "/" + owner + suffix} aria-label={"Údaje souboru " + file.name}>
                  Zobrazit údaje
                </Link>
              )}
            </Downloads>
          );
        })}
        {desk.notice}
        {error ? (
          <Alert severity="warning" action={<Button onClick={() => void refetch()}>Zkusit znovu</Button>}>
            Nepodařilo se načíst stav rozpoznání
          </Alert>
        ) : current?.status === "pending" ? (
          <LinearProgress aria-label={current.label} />
        ) : current?.status === "error" && !readonly && doc?.status !== "archived" ? (
          <p>Údaje můžete zadat ručně</p>
        ) : null}
      </Detail>
    );
  return (
    <div className="stack" {...handlers}>
      <MasterDetail
        title="Podklady"
        back={back}
        beforePanes={
          <>
            {canUpload && (
              <>
                <DropZone
                  type="button"
                  aria-labelledby="upload-action"
                  aria-describedby="upload-formats"
                  disabled={busy}
                  data-dragging={dragging}
                  onClick={() => fileInput.current?.click()}
                >
                  <Upload />
                  <span>
                    <strong id="upload-action">Vyberte soubory</strong> nebo je sem přetáhněte
                  </span>
                  <small id="upload-formats">PDF, obrázky, ISDOC, e-maily · do 5 MB na soubor</small>
                  {busy && <LinearProgress />}
                </DropZone>
                <input
                  ref={fileInput}
                  type="file"
                  hidden
                  multiple
                  disabled={busy}
                  onChange={(e) => {
                    void upload(Array.from(e.currentTarget.files ?? []));
                    e.currentTarget.value = "";
                  }}
                />
              </>
            )}
            <SearchField
              fullWidth
              type="search"
              placeholder="Hledat v podkladech"
              slotProps={{
                htmlInput: { "aria-label": "Hledat v podkladech" },
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <Search fontSize="small" />
                    </InputAdornment>
                  ),
                },
              }}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </>
        }
        list={
          <>
            {((busy && !canUpload) || (!library && !error)) && <LinearProgress />}
            {error && (
              <Alert severity="warning" action={<Button onClick={() => void refetch()}>Zkusit znovu</Button>}>
                Některé vazby a rozpoznané údaje se nepodařilo načíst
              </Alert>
            )}
            <ListToolbar>
              {record ? (
                <RecordFilter className="row">
                  <strong>Podklady k dokladu {recordRow && recordRow.number}</strong>
                  <Button component={Link} to={path + queryString("all")}>
                    Zrušit filtr
                  </Button>
                </RecordFilter>
              ) : (
                <ListStates role="group" aria-label="Stav podkladů">
                  {(["all", "pending", "sorted"] as const).map((k) => (
                    <Button key={k} component={Link} to={path + queryString(k)} aria-pressed={tab === k}>
                      {statuses[k]} <span>{library || k === "all" ? counts[k] : "–"}</span>
                    </Button>
                  ))}
                </ListStates>
              )}
              <ListTools>
                <DocumentTypeFilter kinds={kinds} />
              </ListTools>
            </ListToolbar>
            {list.map(({ d, title, fileName, recognition, status }) => (
              <EvidenceRow key={d.id} data-evidence-row role="group" aria-label={title}>
                <Link
                  className="entry"
                  data-status={status}
                  data-recognition={recognition?.status}
                  to={path + "/" + d.id + suffix}
                  state={{ inbox: back }}
                >
                  <DocumentIcon kind={d.data.kind} />
                  <div>
                    <strong>
                      <DocumentTitle title={title} recognition={recognition} />
                    </strong>
                    {fileName && fileName !== title && <small title={fileName}>{fileName}</small>}
                  </div>
                </Link>
                <span className="row-tools">
                  {library && status === "pending" && <UnassignedChip />}
                  <EvidenceActions
                    doc={d}
                    desk={desk}
                    recognizing={recognition?.status === "pending"}
                    canCreateTask={!session.id}
                  />
                </span>
              </EvidenceRow>
            ))}
            {!list.length && (
              <div className="empty">
                <Empty sx={{ fontSize: 30, color: "#94a0bc", mb: 0.5 }} />
                <EmptyMessage>
                  {query || kinds.length
                    ? "Žádná shoda"
                    : record
                      ? "Žádné propojené podklady"
                      : tab === "pending"
                        ? "Vše je přiřazeno"
                        : "Zatím prázdné"}
                </EmptyMessage>
                {!record && !query && !kinds.length && tab === "pending" && (
                  <p>Podklady lze uložit i bez přiřazení k dokladu</p>
                )}
              </div>
            )}
          </>
        }
      />
    </div>
  );
}
function Detail({
  desk,
  onBack,
  discard,
  records,
  doc,
  used,
  library,
  current,
  children,
}: {
  desk: Desk;
  onBack: () => void;
  discard: () => void;
  records: DocumentRow[];
  doc?: EvidenceDocument;
  used?: EvidenceUsage;
  library?: Library;
  current?: Recognition;
  children: ReactNode;
}) {
  const { state, root, save, busy, readonly, scope, item } = desk;
  const navigate = useNavigate();
  const session = useWork();
  const [discarding, confirmDiscard] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const extraSection = useRef<SectionHandle>(null);
  const linesSection = useRef<SectionHandle>(null);
  const data = doc?.data ?? emptyObservation;
  const editor = useForm<Observation>({
    defaultValues: useMemo(() => formDefaults(data), [data]),
    mode: "onTouched",
  });
  const { register, control, handleSubmit, formState: { isDirty } } = editor;
  const { fields, append, remove: removeLine } = useFieldArray({ control, name: "lines" });
  // Field-array IDs follow the same row when a preceding row is deleted.
  const [sources] = useState(() => new Map(fields.map(({ id }, i) => [id, i])));
  const sourceIndices = fields.map(({ id }) => sources.get(id) ?? null);
  const recognizing = current?.status === "pending";
  const totalIssues = doc?.unresolved?.length ?? 0;
  const needsReview = totalIssues > 0;
  const missingReview = needsReview && current?.differences?.length !== totalIssues;
  const locked = readonly || doc?.status === "archived" || recognizing || missingReview;
  const { review, explicitEmpty, dialog } = useRecognitionReview(editor, current?.differences, sourceIndices, locked || busy);
  const remaining = review?.warnings.size ?? 0;
  const dirty = isDirty || explicitEmpty.size > 0 || (needsReview && sourceIndices.some((source, i) => source !== i));
  const [attempted, setAttempted] = useState(false);
  function showDifference() {
    const first = form.current?.querySelector<HTMLButtonElement>("[data-uncertainty]");
    if (!first) return;
    extraSection.current?.reveal(first);
    linesSection.current?.reveal(first);
    first.focus();
    first.scrollIntoView({ block: "center" });
  }
  const created = useRef(false);
  const blocker = useBlocker(() => dirty && !created.current);
  useBeforeUnload((event) => {
    if (dirty && !created.current) event.preventDefault();
  });
  const { field: kindField, fieldState: kindState } = useController({
    control,
    name: "kind",
    rules: observationRules(Observation.shape.kind),
  });
  const kind = kindField.value;
  const conflict = useMemo(() => {
    if (!doc || data.kind === kind) return;
    const ctx = { ico: desk.workspace.book.company.ico, records };
    const link = doc.links.find((target) => !compatible({ kind }, target, state, ctx));
    if (!link) return;
    const name = targetLabel(link, state, records);
    return "Před změnou typu odpojte vazbu „" + name + "“";
  }, [doc, data.kind, kind, desk.workspace.book.company.ico, records, state]);
  const actionsDisabled = !dirty || locked || busy;
  const saveDisabled = actionsDisabled || !!conflict || fields.length > observationLineLimit;
  const generated = state.activities.find((a) => a.id === doc?.generatedFrom);
  const submit = handleSubmit(
    async (input) => {
      const parsed = Observation.safeParse(input);
      if (!parsed.success) return desk.fail(validationText(parsed.error.issues[0]?.message) ?? "Neplatné údaje podkladu");
      const values = parsed.data;
      const action = doc
        ? correctObservation(doc, values, doc.files, sourceIndices, explicitEmpty)
        : { type: "capture" as const, files: [], data: values };
      if (!action) return discard();
      const result = await save(action);
      if (result && !doc) {
        created.current = true;
        void navigate(root + "/inbox/" + result, { replace: true });
      }
    },
    (errors) => {
      if (!form.current) return;
      const first = Array.from(form.current.querySelectorAll<HTMLInputElement>("[name]")).find((input) =>
        get(errors, input.name),
      );
      if (first) {
        extraSection.current?.reveal(first);
        linesSection.current?.reveal(first);
      }
    },
  );
  const origin = useMemo(() => state.history.find((e) => e.id === doc?.id)?.action, [doc?.id, state.history]);
  const archived = doc?.status === "archived";
  const resume = () => {
    confirmDiscard(false);
    blocker.reset?.();
  };
  const fileName = origin?.type === "upload" ? origin.file.name : state.artifacts.find((f) => f.id === doc?.files[0])?.name;
  return (
    <DocumentPage role="region" aria-label="Detail podkladu">
      <DocumentHeader data-document-header>
        {doc && <DocumentIcon kind={kind} />}
        <div>
          <PageTitle>
            <DocumentTitle
              title={
                doc
                  ? [labels[kind], data.number].filter(Boolean).join(" ")
                  : item === "new" && !readonly
                    ? "Nový podklad"
                    : "Podklad není dostupný"
              }
              recognition={dirty ? undefined : current}
            />
          </PageTitle>
          {fileName && <small title={fileName}>{fileName}</small>}
        </div>
        <span className="header-tools">
          {library && used && !used.sorted && <UnassignedChip />}
          {!dirty && doc && (
            <EvidenceActions
              doc={doc}
              desk={desk}
              recognizing={recognizing}
              canCreateTask={!session.id}
              onRemoved={onBack}
            />
          )}
        </span>
        <Button className="go-back" startIcon={<Back />} aria-label="Zpět na podklady" onClick={onBack} disabled={busy}>
          <span className="caption">Zpět</span>
        </Button>
      </DocumentHeader>
      {remaining > 0 && (
        <Alert severity="warning" role="status" sx={{ mb: 2, alignItems: "center" }}>
          <strong>{differencesLabel(remaining)}</strong>
          {" · "}
          {attempted
            ? "Před uložením vyřešte všechny označené údaje."
            : "Klikněte na označený údaj a vyberte přepis nebo zadejte vlastní hodnotu."}
        </Alert>
      )}
      <div className="detail" data-recognition={current?.status}>
        {!archived && (
          <Paper className="stack" variant="outlined">
            {children}
            {generated && doc?.data.kind !== "invoice" && (
              <div className="inline">
                <Button onClick={() => window.print()} startIcon={<Print />}>
                  Vytisknout
                </Button>
              </div>
            )}
            {doc &&
              !locked &&
              !session.id &&
              origin?.type === "upload" &&
              /\.(xml|ndjson|jsonl)$/i.test(origin.file.name) && (
                <div className="inline">
                  <Button disabled={dirty || busy} component={Link} to={root + "/task/imports?source=" + doc.id}>
                    Připravit import
                  </Button>
                </div>
              )}
            {generated && doc ? (
              <Generated event={generated} doc={doc} />
            ) : (
              (doc || (item === "new" && !readonly)) && (
                <form
                  ref={form}
                  onSubmit={(event) => {
                    if (saveDisabled) return event.preventDefault();
                    if (!remaining) return void submit(event);
                    event.preventDefault();
                    setAttempted(true);
                    showDifference();
                  }}
                  aria-busy={recognizing}
                  noValidate
                >
                  {fields.length > observationLineLimit && (
                    <Alert severity="warning" sx={{ mb: 2 }}>Uložit lze nejvýše {observationLineLimit} položek. Odstraňte přebytečné řádky.</Alert>
                  )}
                  <fieldset className="stack body" disabled={locked || busy}>
                    <DocumentTypeField
                      review={review}
                      field={kindField}
                      disabled={locked || busy}
                      error={conflict ?? validationText(kindState.error?.message)}
                    />
                    <ObservationFields
                      review={review}
                      data={data}
                      kind={kind}
                      control={control}
                      register={register}
                      sectionRef={extraSection}
                    />
                    <ObservationLines
                      review={review}
                      sectionRef={linesSection}
                      control={control}
                      register={register}
                      fields={fields}
                      append={append}
                      remove={removeLine}
                      locked={locked}
                    />
                  </fieldset>
                  <div className="actions" role="group" aria-label="Úpravy podkladu">
                    <Button type="button" disabled={actionsDisabled} onClick={() => confirmDiscard(true)}>
                      Zrušit
                    </Button>
                    <LoaderButton loading={dirty && busy} disabled={saveDisabled}>
                      Uložit
                    </LoaderButton>
                  </div>
                </form>
              )
            )}
          </Paper>
        )}
        {doc && (
          <EvidenceTimeline
            doc={doc}
            state={state}
            records={records}
            library={library}
            scope={scope}
            readonly={readonly}
          />
        )}
      </div>
      {dialog && <RecognitionDialog {...dialog} />}
      {(discarding || blocker.state === "blocked") && (
        <Dialog open onClose={resume} aria-labelledby="discard-source-title">
          <DialogTitle id="discard-source-title">Zahodit neuložené změny?</DialogTitle>
          <DialogActions>
            <Button autoFocus onClick={resume}>
              Pokračovat v úpravách
            </Button>
            <Button color="error" onClick={blocker.proceed ?? discard}>
              Zahodit změny
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </DocumentPage>
  );
}
