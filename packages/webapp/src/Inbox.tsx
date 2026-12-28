import { useWork } from "./WorkSession.js";
import { memo, useState, useMemo, useRef, useEffect, useId, type ReactNode } from "react";
import { get, useForm, useFieldArray, useController } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { formDefaults, DocumentTypeField, ObservationFields, ObservationLines } from "./ObservationFields.js";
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
import Checked from "@mui/icons-material/CheckBoxRounded";
import Unchecked from "@mui/icons-material/CheckBoxOutlineBlankRounded";
import AllTypes from "@mui/icons-material/FilterListOffRounded";
import Empty from "@mui/icons-material/InboxOutlined";
import Restore from "@mui/icons-material/RestoreFromTrashOutlined";
import AddTask from "@mui/icons-material/AddTaskRounded";
import HistoryIcon from "@mui/icons-material/HistoryRounded";
import Back from "@mui/icons-material/ArrowBackRounded";
import Task from "@mui/icons-material/AssignmentOutlined";
import Import from "@mui/icons-material/FileDownloadOutlined";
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
  type EvidenceDocument,
  type DocumentRow,
  Observation,
  type EvidenceUsage,
} from "@open-accounting/ontology";
import type { Library } from "@open-accounting/cloud";
import { api, useAppDispatch } from "./state.js";
import { border, theme } from "./theme.js";
import { editorColumn, editorActions } from "./DocumentEditor.styles.js";
import { LoaderButton } from "./LoaderButton.js";
import { PageTitle } from "./layout.js";
import { taskReference } from "./TaskTable.js";
import { ListFilter, ListStates, ListToolbar, ListTools } from "./ListToolbar.js";
import {
  DocumentIcon,
  documentIcons,
  DocumentTitle,
  recognitionIndex,
  recognitionCaption,
  recognitionSearch,
  isPending,
  type Recognition,
} from "./EvidenceRecognition.js";
import { openEvidenceFile, previewType } from "./DocumentFiles.js";
import { validationText } from "./messages.js";
import { Connections } from "./EvidenceLinks.js";
import type { SectionHandle } from "./EvidenceSection.js";
import { EvidenceTimeline } from "./EvidenceTimeline.js";
import { EvidenceView, MasterDetail, labels, docLabel, targetLabel, Generated, type Desk } from "./EvidenceView.js";

const statuses = { all: "Všechny", pending: "Nepřiřazeno", sorted: "Přiřazeno" };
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
      {EvidenceKind.options.map((kind) => {
        const Icon = documentIcons[kind];
        return (
          <MenuItem key={kind} value={kind}>
            <Icon sx={{ fontSize: 19, color: "action.active" }} />
            {labels[kind]}
            {kinds.includes(kind) ? (
              <Checked color="primary" fontSize="small" sx={{ ml: "auto" }} />
            ) : (
              <Unchecked fontSize="small" sx={{ ml: "auto", color: "action.disabled" }} />
            )}
          </MenuItem>
        );
      })}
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

const DropZone = styled("button")({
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
const Downloads = styled("div")({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
  gap: 8,
  "& .MuiButton-root": { minHeight: 40, overflowWrap: "anywhere" },
  "& a": { justifySelf: "end", fontSize: 13 },
});
const References = styled("nav")({
  display: "flex",
  flexWrap: "wrap",
  gap: 6,
  "& a": {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    borderRadius: 8,
    fontSize: 13,
    fontWeight: 600,
    padding: "7px 10px",
    background: "#f0efff",
  },
  "& a:hover": { background: "#e5e2ff" },
  "& svg": { fontSize: 17 },
});
const DocumentPage = styled("div")({
  ...editorColumn,
  containerType: "inline-size",
  paddingBottom: 32,
  "& .detail > .MuiPaper-root": { padding: "22px 26px 26px", minWidth: 0 },
  "& .detail > .MuiPaper-root:empty": { display: "none" },
  "&& .detail": { padding: 0, borderRadius: 0, overflow: "visible" },
  "& .inline .MuiButton-root": { minWidth: 0, maxWidth: "100%", overflowWrap: "anywhere" },
  "& .actions": { ...editorActions, marginTop: 24, paddingTop: 20, borderTop: border },
  "& .MuiInputBase-root": { fontSize: 14 },
  "@media(max-width:720px)": {
    paddingBottom: 20,
    "& .detail": { gap: 12 },
    "& .detail > .MuiPaper-root": { padding: 16 },
    "& .actions": { marginTop: 16, paddingTop: 16 },
    "&& .grid": { gridTemplateColumns: "minmax(0, 1fr)" },
  },
});
const DocumentHeader = styled("div")({
  display: "flex",
  alignItems: "center",
  gap: 12,
  "& > div": { flex: 1, minWidth: 0 },
  "& small": { display: "block", marginTop: 2 },
  marginBottom: 18,
  "@container (max-width: 490px)": {
    "& .go-back": { minWidth: 36, padding: 8 },
    "& .go-back .MuiButton-startIcon": { margin: 0 },
    "& .go-back .caption": { display: "none" },
  },
  "@container (max-width: 600px)": {
    gap: 8,
    // Keep room for two title lines and the status when the header actions disappear.
    minHeight: 67,
    "& h1": { fontSize: 17 },
    "& [data-document-title] > :first-child": {
      display: "-webkit-box",
      WebkitBoxOrient: "vertical",
      WebkitLineClamp: 2,
      whiteSpace: "normal",
      overflowWrap: "anywhere",
    },
    "& .recognition-label": { display: "none" },
  },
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
  "& .MuiChip-root": { height: 22, fontSize: 12, fontWeight: 500, color: "#885506", background: "#fff3d9" },
  "& .MuiIconButton-root": { width: 40, height: 40 },
  "@container (max-width: 560px)": {
    "&& .entry": {
      display: "grid",
      gridTemplateColumns: "37px minmax(0,1fr)",
      padding: "8px 8px 8px 12px",
      gap: "4px 9px",
    },
    "& .row-tools": { flexDirection: "column-reverse", gap: 0, marginRight: 8 },
    "& .MuiChip-root": { height: 18, fontSize: 11, marginBottom: 4 },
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
  if (readonly) return null;
  const archived = doc.status === "archived";
  const disabled = busy || recognizing;
  const actionHint = recognizing ? "Počkejte na dokončení rozpoznávání" : undefined;
  async function remove() {
    confirmRemoval(false);
    if (await save({ type: "review", document: doc.id, status: "archived" })) onRemoved?.();
  }
  return (
    <>
      <ActionBar role="group" aria-label="Akce podkladu">
        {!archived && canCreateTask && (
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
        {archived ? (
          <Tooltip title={actionHint ?? "Obnovit podklad"} arrow>
            <span>
              <IconButton
                aria-label="Obnovit podklad"
                disabled={disabled}
                onClick={() => void save({ type: "review", document: doc.id, status: "pending" })}
              >
                <Restore fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        ) : (
          <Tooltip title={actionHint ?? "Odstranit podklad"} arrow>
            <span>
              <IconButton aria-label="Odstranit podklad" disabled={disabled} onClick={() => confirmRemoval(true)}>
                <Delete fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        )}
      </ActionBar>
      {removing && (
        <Dialog open onClose={() => confirmRemoval(false)} aria-labelledby={dialogTitle}>
          <DialogTitle id={dialogTitle}>Odstranit podklad?</DialogTitle>
          <DialogContent sx={{ overflowWrap: "anywhere" }}>
            Podklad „{docLabel(doc, state)}“ zmizí ze seznamu. Soubory, historie a existující vazby zůstanou uložené.
          </DialogContent>
          <DialogActions>
            <Button autoFocus onClick={() => confirmRemoval(false)}>
              Zrušit
            </Button>
            <Button color="error" disabled={disabled || archived} onClick={() => void remove()}>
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
  const [drag, over] = useState(false);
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
  const current = doc && index.recognition(doc.id, doc.files);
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
        // Existing record links still open their originals after removal from Podklady.
        .filter((d) => record || d.status !== "archived")
        .map((d) => {
          const used = usage.get(d.id)!;
          const status: Exclude<keyof typeof statuses, "all"> = used.sorted ? "sorted" : "pending";
          const scans = d.files.flatMap((id) => library?.recognition[id] ?? []);
          const recognition = index.recognition(d.id, d.files);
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
              ...scans.map(recognitionSearch),
              ...used.tasks.map((t) => taskReference(t.number)),
              ...used.imports,
              ...used.changes.map((c) => c.title),
            ].join(" "),
          );
          return { d, status, title, fileName, used, terms, recognition };
        })
        .reverse()
    );
  }, [item, state, usage, library, record, index, files]);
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
        key={item + JSON.stringify(doc?.data) + resetVersion}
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
    <div
      className="stack"
      onDragOver={(e) => {
        e.preventDefault();
        if (canUpload && !busy && e.dataTransfer.types.includes("Files")) over(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) over(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        over(false);
        if (canUpload && !busy) void upload(Array.from(e.dataTransfer.files));
      }}
    >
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
                  data-dragging={drag}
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
                  {library && status === "pending" && <Chip component="span" size="small" label={statuses.pending} />}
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
                  <p>Podklady lze uložit i bez objednávky nebo faktury</p>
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
  const {
    register,
    control,
    handleSubmit,
    formState: { isDirty: dirty },
  } = useForm<Observation>({
    defaultValues: useMemo(() => formDefaults(data), [data]),
    resolver: zodResolver(Observation),
    mode: "onTouched",
  });
  const created = useRef(false);
  const blocker = useBlocker(() => dirty && !created.current);
  useBeforeUnload((event) => {
    if (dirty && !created.current) event.preventDefault();
  });
  const { fields, append, remove: removeLine } = useFieldArray({ control, name: "lines" });
  const { field: kindField, fieldState: kindState } = useController({ control, name: "kind" });
  const kind = kindField.value;
  const conflict = useMemo(() => {
    if (!doc || data.kind === kind) return;
    const ctx = { ico: desk.workspace.book.company.ico, records };
    const link = doc.links.find((target) => !compatible({ kind }, target, state, ctx));
    if (!link) return;
    const name = targetLabel(link, state, records);
    return "Před změnou typu odpojte vazbu „" + name + "“";
  }, [doc, data.kind, kind, desk.workspace.book.company.ico, records, state]);
  // Field-array IDs follow the same row when a preceding row is deleted.
  const [sources] = useState(() => new Map(fields.map(({ id }, i) => [id, i])));
  const recognizing = current?.status === "pending";
  const locked = readonly || doc?.status === "archived" || recognizing;
  const actionsDisabled = !dirty || locked || busy;
  const generated = state.activities.find((a) => a.id === doc?.generatedFrom);
  const submit = handleSubmit(
    async (values) => {
      if (actionsDisabled || conflict) return;
      const action = doc
        ? correctObservation(
            doc,
            values,
            doc.files,
            fields.map(({ id }) => sources.get(id) ?? null),
          )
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
  const usageLabel = archived ? "Odstraněno ze seznamu" : used?.sorted ? statuses.sorted : library && statuses.pending;
  return (
    <DocumentPage role="region" aria-label="Detail podkladu">
      <DocumentHeader data-document-header>
        {doc && <DocumentIcon kind={kind} />}
        <div>
          <PageTitle>
            <DocumentTitle
              title={
                doc
                  ? docLabel({ ...doc, data: { ...data, kind } }, state)
                  : item === "new" && !readonly
                    ? "Nový podklad"
                    : "Podklad není dostupný"
              }
              recognition={dirty ? undefined : current}
            />
          </PageTitle>
          {doc && (
            <small>
              {dirty
                ? "Neuložené změny"
                : current && (
                    <span
                      className={
                        current.status === "done" || current.status === "manual" ? "recognition-label" : undefined
                      }
                    >
                      {current.label}
                      {usageLabel && " · "}
                    </span>
                  )}
              {!dirty && usageLabel}
            </small>
          )}
        </div>
        {!dirty && doc && (
          <EvidenceActions
            doc={doc}
            desk={desk}
            recognizing={recognizing}
            canCreateTask={!session.id}
            onRemoved={onBack}
          />
        )}
        <Button className="go-back" startIcon={<Back />} aria-label="Zpět na podklady" onClick={onBack} disabled={busy}>
          <span className="caption">Zpět</span>
        </Button>
      </DocumentHeader>
      <div className="detail" data-recognition={current?.status}>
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
              <form ref={form} onSubmit={submit} aria-busy={recognizing} noValidate>
                <fieldset className="stack body" disabled={locked || busy}>
                  <DocumentTypeField
                    field={kindField}
                    disabled={locked || busy}
                    error={conflict ?? validationText(kindState.error?.message)}
                  />
                  <ObservationFields
                    data={data}
                    kind={kind}
                    control={control}
                    register={register}
                    sectionRef={extraSection}
                  />
                  <ObservationLines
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
                  <LoaderButton loading={dirty && busy} disabled={actionsDisabled || !!conflict}>
                    Uložit
                  </LoaderButton>
                </div>
              </form>
            )
          )}
        </Paper>
        {doc && (
          <Paper variant="outlined">
            <Connections
              key={kind}
              desk={desk}
              rows={records}
              doc={doc}
              kind={kind}
              used={used}
              locked={locked}
              disabled={dirty || busy}
            >
              {used && (used.tasks.length > 0 || used.imports.length > 0 || used.changes.length > 0) && (
                <References aria-label="Použití podkladu">
                  {used.tasks.map((t) => (
                    <Link key={t.id} to={root + "/task/" + t.id}>
                      <Task /> {taskReference(t.number)}
                    </Link>
                  ))}
                  {used.changes.map((c) => (
                    <Link key={c.id} to={root + "/task/changes/" + c.id}>
                      <HistoryIcon /> Potvrzená změna · {c.title}
                    </Link>
                  ))}
                  {used.imports.map((name) => (
                    <Link key={name} to={root + "/task/imports"}>
                      <Import /> Import · {name}
                    </Link>
                  ))}
                </References>
              )}
            </Connections>
          </Paper>
        )}
        {doc && (
          <Paper variant="outlined">
            <EvidenceTimeline
              doc={doc}
              state={state}
              records={records}
              library={library}
              scope={scope}
              readonly={readonly}
            />
          </Paper>
        )}
      </div>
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
