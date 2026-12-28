import { memo, useEffect } from "react";
import { Link, useSearchParams } from "react-router";
import { Alert, Button, LinearProgress, MenuItem } from "@mui/material";
import { styled } from "@mui/material/styles";
import Open from "@mui/icons-material/RadioButtonCheckedRounded";
import Active from "@mui/icons-material/PlayCircleOutlineRounded";
import Review from "@mui/icons-material/RateReviewOutlined";
import Done from "@mui/icons-material/CheckCircleOutlineRounded";
import Cancelled from "@mui/icons-material/RemoveCircleOutlineRounded";
import Chat from "@mui/icons-material/ChatBubbleOutlineRounded";
import Person from "@mui/icons-material/PersonOutlineRounded";
import Group from "@mui/icons-material/PeopleOutlineRounded";
import Bot from "@mui/icons-material/SmartToyOutlined";
import Empty from "@mui/icons-material/InboxOutlined";
import type { Actor, Task, TaskBucket, TaskList } from "@open-accounting/cloud";
import { api, type Scope } from "./state.js";
import { errorText } from "./messages.js";
import { ListFilter, ListStates, ListToolbar, ListTools } from "./ListToolbar.js";
import { border } from "./theme.js";

const buckets = [
  ["open", "Otevřené"],
  ["active", "Aktivní"],
  ["closed", "Uzavřené"],
] as const;
export const taskStates = {
  open: { label: "Otevřeno", icon: Open, color: "#168465" },
  working: { label: "Řeší se", icon: Active, color: "#5549d6" },
  review: { label: "Ke kontrole", icon: Review, color: "#986216" },
  done: { label: "Dokončeno", icon: Done, color: "#7952c6" },
  cancelled: { label: "Uzavřeno bez dokončení", icon: Cancelled, color: "#64718a" },
};

export function taskStatus(task: Task) {
  return taskStates[task.status === "closed" ? (task.outcome ?? "done") : task.status];
}

export function taskReference(number: number) {
  return "Úkol #" + String(number).padStart(3, "0");
}

function taskLabel(task: TaskList["rows"][number]) {
  const reference = taskReference(task.number);
  const words = task.description.trim().split(/\s+/u, 6).join(" ");
  if (!words) return reference;
  const preview = Array.from(words).slice(0, 64).join("").trimEnd();
  return reference + " - " + preview.replace(/(?:\.{3}|…)$/u, "") + "…";
}

const timestamp = new Intl.DateTimeFormat("cs-CZ", {
  day: "numeric",
  month: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const actorKey = (actor: Actor) => actor.type + ":" + actor.id;
const actorName = (actor: Actor) => (actor.type === "agent" ? "Agent · " + actor.name : actor.name);
const pageSize = 30;

function ActorFilter({
  name,
  value,
  options,
  onChange,
}: {
  name: "author" | "assignee";
  value: string;
  options: Actor[];
  onChange: (value: string) => void;
}) {
  const author = name === "author";
  const label = author ? "Autor" : "Řešitel";
  const selected = options.find((actor) => actorKey(actor) === value);
  const unavailable = value && !selected && value !== "unassigned";
  const caption = selected ? actorName(selected) : value === "unassigned" ? "Bez řešitele" : label;
  return (
    <ListFilter name={name} label={label} caption={caption} value={value} onChange={onChange}>
      <MenuItem value="">{author ? "Všichni autoři" : "Všichni řešitelé"}</MenuItem>
      {unavailable && (
        <MenuItem value={value} disabled>
          {author ? "Nedostupný autor" : "Nedostupný řešitel"}
        </MenuItem>
      )}
      {!author && <MenuItem value="unassigned">Bez řešitele</MenuItem>}
      {options.map((actor) => (
        <MenuItem key={actorKey(actor)} value={actorKey(actor)}>
          {actorName(actor)}
        </MenuItem>
      ))}
    </ListFilter>
  );
}

const TaskRow = memo(function TaskRow({
  task,
  path,
  search,
}: {
  task: TaskList["rows"][number];
  path: string;
  search: string;
}) {
  const { label, icon: StatusIcon, color } = taskStatus(task);
  const assignees = task.assignees ?? (task.assignee ? [task.assignee] : []);
  const AssigneeIcon = assignees.length > 1 ? Group : assignees[0]?.type === "agent" ? Bot : Person;
  const summary = assignees.map(actorName).join(", ") || "Bez řešitele";
  return (
    <tr>
      <td className="summary">
        <StatusIcon style={{ color }} />
        <div>
          <Link to={path + task.id} state={{ taskList: search }} title={task.description || undefined}>
            {taskLabel(task)}
          </Link>
          <div className="meta">
            <span style={{ color }}>{label}</span>
            <span title="Autor">{actorName(task.author)}</span>
            <time title="Poslední aktivita" dateTime={new Date(task.updated).toISOString()}>
              {timestamp.format(task.updated)}
            </time>
          </div>
        </div>
      </td>
      <td className="assignee" title={summary} aria-label={summary}>
        <AssigneeIcon />
        <span>{assignees[0]?.name ?? summary}</span>
        {assignees.length > 1 && <b>+{assignees.length - 1}</b>}
      </td>
      <td className="comments" title="Počet komentářů">
        <Chat />
        <span data-comments aria-label={`Počet komentářů: ${task.comments}`}>
          {task.comments}
        </span>
      </td>
    </tr>
  );
});

export const TaskTable = memo(function TaskTable({ scope, path }: { scope: Scope; path: string }) {
  const [params, setParams] = useSearchParams();
  const status: TaskBucket = buckets.find(([key]) => key === params.get("status"))?.[0] ?? "open";
  const author = params.get("author") || undefined;
  const assignee = params.get("assignee") || undefined;
  const page = Math.max(0, Math.min(10000000, Math.floor(Number(params.get("page")) || 0)));
  const {
    currentData: list,
    data,
    error,
  } = api.useTasksQuery(
    { scope, status, author, assignee, page },
    {
      refetchOnMountOrArgChange: true,
      pollingInterval: 20000,
      skipPollingIfUnfocused: true,
      selectFromResult: ({ currentData, data, error }) => ({ currentData, data, error }),
    },
  );
  const pages = Math.ceil((list?.count ?? 0) / pageSize);
  useEffect(() => {
    // Another writer may have moved or deleted the last task on this page.
    if (list && page && page >= pages) {
      const next = new URLSearchParams(params);
      if (pages > 1) next.set("page", String(pages - 1));
      else next.delete("page");
      setParams(next, { replace: true });
    }
  }, [list, page, pages, params, setParams]);
  function filter(key: "status" | "author" | "assignee" | "page", value: string) {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (value) next.set(key, value);
    else next.delete(key);
    // Let an immediately following filter change build on this selection.
    setParams(next, { replace: true, flushSync: true });
  }
  const empty =
    author || assignee
      ? "Žádné úkoly pro vybrané filtry"
      : status === "open"
        ? "Zatím žádné otevřené úkoly"
        : status === "active"
          ? "Žádné aktivní úkoly"
          : "Žádné uzavřené úkoly";
  const search = params.toString();
  return (
    <List aria-label="Seznam úkolů">
      <ListToolbar className="filters">
        <ListStates role="group" aria-label="Stav úkolu">
          {buckets.map(([key, label]) => (
            <Button
              key={key}
              data-task-status={key}
              aria-pressed={status === key}
              onClick={() => filter("status", key === "open" ? "" : key)}
            >
              {label}
              <span>{data?.counts[key] ?? "–"}</span>
            </Button>
          ))}
        </ListStates>
        <ListTools>
          <ActorFilter
            name="author"
            value={author ?? ""}
            options={data?.authors ?? []}
            onChange={(value) => filter("author", value)}
          />
          <ActorFilter
            name="assignee"
            value={assignee ?? ""}
            options={data?.assignees ?? []}
            onChange={(value) => filter("assignee", value)}
          />
        </ListTools>
      </ListToolbar>
      {error && <Alert severity="error">{errorText(error)}</Alert>}
      {list ? (
        <table aria-label="Úkoly">
          <thead>
            <tr>
              <th>Úkol, stav, autor a poslední aktivita</th>
              <th>Řešitelé</th>
              <th>Komentáře</th>
            </tr>
          </thead>
          <tbody>
            {list.rows.map((task) => (
              <TaskRow key={task.id} task={task} path={path} search={search} />
            ))}
            {!list.rows.length && (
              <tr>
                <td className="no-results" colSpan={3}>
                  <Empty />
                  {empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      ) : (
        !error && <LinearProgress />
      )}
      {pages > 1 && (
        <div className="pagination">
          <Button size="small" disabled={!page} onClick={() => filter("page", page === 1 ? "" : String(page - 1))}>
            Předchozí
          </Button>
          {page + 1} / {pages}
          <Button size="small" disabled={page + 1 >= pages} onClick={() => filter("page", String(page + 1))}>
            Další
          </Button>
        </div>
      )}
    </List>
  );
});

const List = styled("section")({
  border,
  borderRadius: 14,
  background: "white",
  overflow: "hidden",
  color: "#20293d",
  containerType: "inline-size",
  "@media (min-width: 721px)": {
    "&&": { flexShrink: 1, minHeight: 132, overflowY: "auto", scrollPaddingTop: 100 },
    "& .filters": { position: "sticky", top: 0, zIndex: 1 },
  },
  "& .assignee > span": { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  "& table": { width: "100%", borderCollapse: "collapse" },
  "& thead": { position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" },
  "& tbody tr": {
    display: "grid",
    position: "relative",
    gridTemplateColumns: "minmax(0,1fr) minmax(0,22%) 64px",
    alignItems: "center",
    gap: 16,
    padding: "17px 22px",
  },
  "& tr+tr": { borderTop: border },
  "& tr:has(a):hover": { background: "#fafaff" },
  "& td": { padding: 0, display: "flex", alignItems: "center", gap: 8, minWidth: 0 },
  "& .summary": { alignItems: "flex-start", gap: 12 },
  "& .summary > div": { minWidth: 0 },
  "& .summary > svg": { fontSize: 20, marginTop: 1 },
  "& .summary a": {
    display: "block",
    color: "inherit",
    fontSize: 15,
    fontWeight: 650,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  "& .summary a::after": { content: '""', position: "absolute", inset: 0 },
  "& .summary a:hover": { color: "#5146c6", textDecoration: "none" },
  "& .summary a:focus-visible::after": { outline: "2px solid #5549d6", outlineOffset: -2 },
  "& .meta": {
    display: "flex",
    flexWrap: "wrap",
    columnGap: 9,
    rowGap: 2,
    marginTop: 4,
    fontSize: 13,
    color: "#64718a",
    overflowWrap: "anywhere",
  },
  "& .meta span:first-child": { fontWeight: 550 },
  "& .meta > :not(:first-child)::before": { content: '"·"', marginRight: 9, color: "#8e99b0" },
  "& .assignee, & .comments": { fontSize: 13, color: "#5c6982" },
  "& .assignee b": {
    position: "relative",
    padding: "2px 6px",
    borderRadius: 12,
    fontSize: 12,
    color: "#5146c6",
    background: "#ebe9ff",
    fontWeight: 600,
  },
  "& .comments": { justifyContent: "flex-end", fontVariantNumeric: "tabular-nums" },
  "& .assignee svg, & .comments svg": { fontSize: 18 },
  "& .no-results": {
    gridColumn: "1/-1",
    justifyContent: "center",
    flexDirection: "column",
    padding: "34px 0",
    fontWeight: 550,
    color: "#66728b",
    textAlign: "center",
  },
  "& .no-results svg": { fontSize: 30, color: "#94a0bc" },
  "& .pagination": {
    display: "flex",
    alignItems: "center",
    borderTop: border,
    padding: "8px 14px",
    justifyContent: "space-between",
    color: "#5c6982",
    fontSize: 13,
  },
  "@container (max-width: 720px)": {
    "& tbody tr": { padding: "15px 14px", gap: "8px 12px", gridTemplateColumns: "minmax(0,1fr) auto" },
    "& .comments": { gridColumn: 2, gridRow: 1, alignSelf: "start", marginTop: 2 },
    "& .assignee": { gridColumn: "1/-1", marginLeft: 32 },
    "& .meta": { fontSize: 12 },
  },
});
