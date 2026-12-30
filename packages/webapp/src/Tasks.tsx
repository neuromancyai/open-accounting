import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import {
  Alert,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
  Paper,
  TextField,
} from "@mui/material";
import { styled } from "@mui/material/styles";
import Attach from "@mui/icons-material/AttachFile";
import Delete from "@mui/icons-material/DeleteOutline";
import Send from "@mui/icons-material/SendRounded";
import { TaskTimeline, proposalLabel, proposalSize } from "./TaskTimeline.js";
import { TaskCompletion } from "./TaskCompletion.js";
import { TaskAttachments } from "./TaskAttachments.js";
import { TaskSourcePicker } from "./TaskSourcePicker.js";
import type { TaskDecision, TaskOutcome, TaskInput, TaskProgress, WorkAction } from "@open-accounting/cloud";
import type { Context } from "./Workspace.js";
import { api, useAppDispatch } from "./state.js";
import { LoaderButton } from "./LoaderButton.js";
import { toUpload } from "./DocumentFiles.js";
import { errorText } from "./messages.js";
import { useWork } from "./WorkSession.js";
import { TaskSelectors } from "./TaskSelectors.js";
import { TaskTable, taskReference, taskStatus } from "./TaskTable.js";
const phases = {
  draft: "Návrh",
  committed: "Potvrzeno",
  discarded: "Odmítnuto",
  review: "Ke kontrole",
  stale: "Změněno",
};
type Props = {
  context: Context;
  source: string;
  id?: string;
  busy: boolean;
  start: (a: WorkAction) => Promise<boolean>;
};
export function Tasks({ context, source, id, busy, start }: Props) {
  const {
    scope,
    root,
    workspace: { role },
  } = context;
  const session = useWork();
  const writable = role !== "reader";
  const [deleteRevision, confirmDelete] = useState<number>();
  const { state: locationState } = useLocation();
  const [prompt, type] = useState("");
  const [selected, choose] = useState<string[]>(source ? [source] : []);
  const [status, setStatus] = useState<TaskProgress>("open");
  const [assignees, setAssignees] = useState<string[]>([]);
  const [completion, finish] = useState<TaskOutcome>();
  const [problem, fail] = useState("");
  const [uploading, upload] = useState(false);
  const [drag, over] = useState(false);
  const [files, queue] = useState<File[]>([]);
  const removeFile = useCallback((index: number) => queue((current) => current.filter((_, i) => i !== index)), []);
  const removeSource = useCallback((id: string) => choose((current) => current.filter((s) => s !== id)), []);
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const current = api.useTaskQuery(
    { scope, id: id ?? "" },
    {
      skip: !id,
      refetchOnMountOrArgChange: true,
      pollingInterval: 8000,
      selectFromResult: ({ currentData, error }) => ({ currentData, error }),
    },
  );
  const [edit, { isLoading }] = api.useEditTaskMutation();
  const [storeFile] = api.useProcessEvidenceMutation({ selectFromResult: () => ({}) });
  const gone = current.error && "status" in current.error && current.error.status === 404;
  const task = gone ? undefined : current.currentData?.task;
  const { currentData: state, refetch, isFetching } = api.useEvidenceQuery(scope, {
    skip: !task?.sources.length && !selected.length,
    refetchOnMountOrArgChange: true,
  });
  // A bookmarked task URL can refer to a document that has since been removed.
  const sources = useMemo(
    () => selected.filter((id) => state?.documents.some((doc) => doc.id === id && doc.status !== "archived")),
    [selected, state],
  );
  // An attachment can arrive via polling while our copy of the library is older.
  const missing = state && task?.sources.find((id) => !state.documents.some((d) => d.id === id));
  useEffect(() => {
    if (missing) void refetch();
  }, [missing, refetch]);
  const disabled = busy || uploading || isLoading || (!!selected.length && isFetching && !state);
  const capacity = 64 - files.length - (task?.sources.length ?? 0);
  const path = root + "/task/";
  const error = gone ? "Úkol už není dostupný" : problem || (current.error && id ? errorText(current.error) : "");
  const send = useCallback(
    async (data: TaskInput) => {
      fail("");
      try {
        const response = await edit({ scope, data }).unwrap();
        if (data.type === "delete") {
          void navigate({ pathname: root + "/task", search: locationState?.taskList }, { replace: true });
          return true;
        }
        dispatch(
          api.util.upsertQueryEntries([
            { endpointName: "task", arg: { scope, id: response.task.id }, value: response },
          ]),
        );
        if (data.type === "open") {
          const taskList = response.task.status === "working" ? "?status=active" : "";
          void navigate(path + response.task.id, { state: { taskList } });
        }
        if (data.type === "comment" || data.type === "open") type("");
        if ("sources" in data) choose([]);
        return true;
      } catch (e) {
        fail(errorText(e));
        return false;
      }
    },
    [dispatch, edit, locationState?.taskList, navigate, path, root, scope],
  );
  const changeStatus = useCallback(
    (status: TaskProgress) => {
      if (task)
        void send({ type: "status", id: task.id, revision: task.revision, requestId: crypto.randomUUID(), status });
    },
    [task, send],
  );
  const changeAssignees = useCallback(
    (users: string[]) => {
      if (task)
        void send({
          type: "assign",
          id: task.id,
          revision: task.revision,
          requestId: crypto.randomUUID(),
          users,
        });
    },
    [task, send],
  );
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (disabled) return;
    upload(true);
    fail("");
    try {
      const refs = [...sources];
      if (refs.length > capacity) {
        fail("K jednomu úkolu lze připojit nejvýše 64 podkladů");
        return;
      }
      for (const f of files) {
        if (f.size > 5242880) throw { error: "body-too-large" };
        const requestId = crypto.randomUUID();
        const value = await storeFile({ scope, data: { requestId, upload: await toUpload(f) } }).unwrap();
        refs.push(requestId);
        choose([...refs]);
        queue((current) => current.slice(1));
        dispatch(api.util.upsertQueryEntries([{ endpointName: "evidence", arg: scope, value }]));
      }
      if (!id)
        await send({
          type: "open",
          requestId: crypto.randomUUID(),
          text: prompt,
          sources: refs,
          status,
          users: assignees,
        });
      else if (prompt.trim())
        await send({ type: "comment", id, requestId: crypto.randomUUID(), text: prompt, sources: refs });
      else if (refs.length) await send({ type: "attach", id, requestId: crypto.randomUUID(), sources: refs });
    } catch (e) {
      fail(errorText(e));
    } finally {
      upload(false);
    }
  }
  function action(type: "claim" | "release" | "review" | "return" | "reopen") {
    if (!task) return;
    const target = { id: task.id, revision: task.revision, requestId: crypto.randomUUID() };
    void send({ ...target, type });
  }
  const editor = (
    <Composer
      onSubmit={submit}
      className={drag ? "drag" : ""}
      onDrop={(e) => {
        e.preventDefault();
        over(false);
        if (!disabled) queue([...files, ...Array.from(e.dataTransfer.files)]);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        over(true);
      }}
      onDragLeave={() => over(false)}
    >
      <TaskAttachments
        files={files}
        sources={sources}
        evidence={state}
        disabled={disabled}
        removeFile={removeFile}
        removeSource={removeSource}
      />
      <TextField
        name="prompt"
        disabled={disabled}
        value={prompt}
        onChange={(e) => type(e.target.value)}
        multiline
        minRows={2}
        maxRows={12}
        fullWidth
        variant="standard"
        placeholder={
          id
            ? "Napište komentář nebo přidejte další podklady…"
            : "Co je potřeba udělat? Napište zadání nebo sem přetáhněte soubory…"
        }
        slotProps={{
          input: { disableUnderline: true },
          htmlInput: { maxLength: 5000, "aria-label": id ? "Komentář" : "Zadání" },
        }}
      />
      {session.id && <small>Úkoly, komentáře a přílohy se ukládají hned, i při práci v návrhu</small>}
      <div className="controls">
        <Button size="small" component="label" disabled={disabled} startIcon={<Attach />}>
          Přiložit
          <input
            type="file"
            multiple
            hidden
            onChange={(e) => {
              queue([...files, ...Array.from(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
        </Button>
        <TaskSourcePicker
          scope={scope}
          attached={task?.sources}
          sources={sources}
          capacity={capacity}
          disabled={disabled}
          choose={choose}
        />
        {!id && (
          <TaskSelectors
            scope={scope}
            disabled={disabled}
            status={status}
            assignees={assignees}
            onStatus={setStatus}
            onAssignees={setAssignees}
          />
        )}
        <LoaderButton
          sx={{ ml: id ? "auto" : 0 }}
          disabled={!prompt.trim() && !sources.length && !files.length}
          loading={disabled}
          endIcon={<Send />}
        >
          {id ? "Odeslat" : "Vytvořit úkol"}
        </LoaderButton>
      </div>
    </Composer>
  );
  const issues = error && (
    <Alert severity="error" onClose={() => fail("")}>
      {error}
    </Alert>
  );
  if (!id)
    return (
      <>
        {writable && editor}
        {issues}
        <TaskTable scope={scope} path={path} />
      </>
    );
  if (!task) return issues || <LinearProgress />;
  const ended = task.status === "closed";
  const pending = task.changes.some((c) => c.phase !== "committed" && c.phase !== "discarded");
  async function closeTask(outcome: TaskOutcome, decisions?: TaskDecision[]) {
    if (!task || disabled) return;
    const ok = await send({
      type: "close",
      outcome,
      decisions,
      id: task.id,
      revision: task.revision,
      requestId: crypto.randomUUID(),
    });
    if (ok && task.changes.some((c) => c.id === session.id)) session.activate("");
    finish(undefined);
  }
  function requestClose(outcome: TaskOutcome) {
    if (pending) finish(outcome);
    else void closeTask(outcome);
  }
  return (
    <>
      {issues}
      <div className="columns">
        <div className="stack">
          <Paper className="pad stack" variant="outlined">
            <div className="row">
              <h2>
                {taskReference(task.number)} - {task.title}
              </h2>
              <Chip size="small" label={taskStatus(task).label} />
            </div>
            <TaskTimeline
              entries={current.currentData?.entries ?? []}
              sources={task.sources}
              root={root}
              title={task.title}
              evidence={state}
            />
          </Paper>
          {writable && !ended && editor}
        </div>
        <div className="stack">
          <Paper variant="outlined" className="pad stack">
            {writable && task.status !== "closed" ? (
              <>
                <TaskSelectors
                  scope={scope}
                  disabled={disabled}
                  status={task.status}
                  assignees={task.assignees ?? []}
                  onStatus={changeStatus}
                  onAssignees={changeAssignees}
                />
                {task.status !== "review" &&
                  (current.currentData?.canRelease ? (
                    <Button disabled={disabled} onClick={() => action("release")}>
                      Uvolnit úkol
                    </Button>
                  ) : (
                    <Button disabled={disabled} variant="outlined" onClick={() => action("claim")}>
                      {task.assignees?.length ? "Přidat se k řešitelům" : "Převzít úkol"}
                    </Button>
                  ))}
              </>
            ) : (
              <>
                <h3>Řešitelé</h3>
                <span>{task.assignees?.map((a) => a.name).join(", ") || "Bez řešitele"}</span>
              </>
            )}
          </Paper>
          <Paper variant="outlined" className="pad stack">
            {task.changes.length > 0 && <h3>Návrhy · {task.changes.length}</h3>}
            {task.changes.map((c) => (
              <Link key={c.id} className="version" to={root + "/task/changes/" + c.id}>
                <strong>{proposalLabel(c)}</strong>
                <small>
                  {phases[c.phase]} · {proposalSize(c)} · v{c.revision}
                </small>
              </Link>
            ))}
            {writable && !ended && !session.id && (
              <Button
                variant="outlined"
                disabled={disabled}
                onClick={() =>
                  void start({
                    type: "start",
                    task: id,
                    id: crypto.randomUUID(),
                    change: {
                      title: task.changes.length
                        ? task.title.slice(0, 149) + " · " + (task.changes.length + 1)
                        : task.title,
                      sources: task.sources,
                      operations: [],
                    },
                  })
                }
              >
                Zahájit návrh
              </Button>
            )}
            {writable &&
              (ended ? (
                <Button onClick={() => action("reopen")} disabled={disabled}>
                  Znovu otevřít
                </Button>
              ) : (
                <>
                  {task.status === "review" ? (
                    <Button disabled={disabled} onClick={() => action("return")}>
                      Vrátit k doplnění
                    </Button>
                  ) : (
                    <Button disabled={disabled} onClick={() => action("review")}>
                      Požádat o kontrolu
                    </Button>
                  )}
                  <Button disabled={disabled} variant="contained" onClick={() => requestClose("done")}>
                    Dokončit úkol
                  </Button>
                  <Button disabled={disabled} onClick={() => requestClose("cancelled")}>
                    Uzavřít bez dokončení
                  </Button>
                </>
              ))}
          </Paper>
          {current.currentData?.canDelete && (
            <Button
              color="error"
              disabled={disabled || pending}
              startIcon={<Delete />}
              onClick={() => confirmDelete(task.revision)}
            >
              Odstranit úkol
            </Button>
          )}
        </div>
      </div>
      {completion && (
        <TaskCompletion
          task={task}
          root={root}
          outcome={completion}
          busy={disabled}
          onClose={() => finish(undefined)}
          onConfirm={(decisions) => void closeTask(completion, decisions)}
        />
      )}
      <Dialog
        open={deleteRevision !== undefined}
        onClose={() => confirmDelete(undefined)}
        aria-labelledby="delete-task-title"
      >
        <DialogTitle id="delete-task-title">Odstranit úkol?</DialogTitle>
        <DialogContent sx={{ overflowWrap: "anywhere" }}>
          Úkol „{task.title}“ zmizí ze všech seznamů. Komentáře, podklady a historie změn zůstanou uložené.
        </DialogContent>
        <DialogActions>
          <Button autoFocus onClick={() => confirmDelete(undefined)}>
            Zrušit
          </Button>
          <Button
            color="error"
            disabled={disabled}
            onClick={() => {
              if (deleteRevision === undefined) return;
              confirmDelete(undefined);
              void send({ type: "delete", id: task.id, revision: deleteRevision, requestId: crypto.randomUUID() });
            }}
          >
            Odstranit
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
const Composer = styled("form")({
  containerType: "inline-size",
  display: "grid",
  gridTemplateColumns: "minmax(0,1fr)",
  overflowWrap: "anywhere",
  padding: "18px 22px",
  gap: 12,
  border: "1px solid #d6dcec",
  background: "white",
  borderRadius: 14,
  boxShadow: "0 5px 16px #22235006",
  "&:focus-within,&.drag": { borderColor: "#675de4", boxShadow: "0 0 0 3px #5249db12" },
  "& .controls": {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    paddingTop: 12,
    borderTop: "1px solid #eef0f7",
  },
  "& .task-fields": {
    marginLeft: "auto",
    gridTemplateColumns: "124px minmax(0,188px)",
    gap: 8,
    "& label > span:first-child": { display: "none" },
    "& select": { fontSize: 13, height: 36 },
  },
  "@container (max-width: 650px)": {
    "& .task-fields": {
      order: -1,
      width: "100%",
      gridTemplateColumns: "minmax(0, 0.85fr) minmax(0, 1.15fr)",
      marginBottom: 4,
    },
    "& .controls button[type=submit]": { marginLeft: "auto" },
  },
  "@container (max-width: 282px)": {
    "& .task-fields": { gridTemplateColumns: "minmax(0, 1fr)" },
  },
  "@media(max-width:600px)": {
    padding: 14,
    "& .controls": { gap: 4 },
    "& .controls button[type=submit]": { width: "100%" },
  },
});
