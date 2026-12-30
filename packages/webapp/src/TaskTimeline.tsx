import { memo } from "react";
import { Link } from "react-router";
import { styled } from "@mui/material/styles";
import Person from "@mui/icons-material/PersonAddAltOutlined";
import Progress from "@mui/icons-material/SwapHorizRounded";
import Review from "@mui/icons-material/RateReviewOutlined";
import Draft from "@mui/icons-material/DriveFileRenameOutlineRounded";
import Accepted from "@mui/icons-material/CheckCircleOutlineRounded";
import Declined from "@mui/icons-material/RemoveCircleOutlineRounded";
import File from "@mui/icons-material/AttachFileRounded";
import Bot from "@mui/icons-material/SmartToyOutlined";
import type { Actor, TaskEntry, WorkHeader } from "@open-accounting/cloud";
import type { EvidenceState } from "@open-accounting/ontology";
import { docLabel } from "./EvidenceView.js";
import { taskStates } from "./TaskTable.js";
import { Timeline, TimelineItem, TimelineTime } from "./Timeline.js";

const name = (actor: Actor) => (actor.type === "agent" ? "Agent · " + actor.name : actor.name);
const names = (actors?: Actor[]) => actors?.map(name).join(", ");
const actions = {
  open: "Zadání",
  comment: "Komentář",
  attach: "Přidání podkladů",
  claim: "Převzetí úkolu",
  release: "Uvolnění úkolu",
  assign: "Změna řešitele",
  status: "Změna stavu",
  review: "Žádost o kontrolu",
  return: "Vráceno k doplnění",
  close: "Dokončení úkolu",
  reopen: "Znovu otevřeno",
  delete: "Odstranění úkolu",
  change: "Změna návrhu",
};
function eventLabel(entry: TaskEntry) {
  const { type, work, added, removed, assignee } = entry;
  if (work) {
    switch (work.phase) {
      case "draft":
        return work.revision === 1 ? "Zahájení návrhu" : "Úprava návrhu";
      case "review":
        return "Návrh ke kontrole";
      case "committed":
        return "Přijetí návrhu";
      case "discarded":
        return "Odmítnutí návrhu";
      case "stale":
        return "Neaktuální návrh";
    }
  }
  if (type === "close" && entry.outcome === "cancelled") return "Uzavření bez dokončení";
  if (type === "assign" && (added?.length || removed?.length)) {
    return [added?.length ? "Přiřazení · " + names(added) : "", removed?.length ? "Odebrání · " + names(removed) : ""]
      .filter(Boolean)
      .join(" · ");
  }
  const assignment =
    type === "open" || type === "assign"
      ? names(added) || (assignee === null ? "Bez řešitele" : assignee && name(assignee))
      : "";
  return [actions[type], entry.status && taskStates[entry.status].label, assignment].filter(Boolean).join(" · ");
}
function eventIcon({ type, work, outcome }: TaskEntry) {
  if (work?.phase === "committed" || (type === "close" && outcome !== "cancelled")) return Accepted;
  if (work?.phase === "discarded" || type === "close" || type === "delete") return Declined;
  if (work?.phase === "review" || type === "review") return Review;
  if (work) return Draft;
  if (type === "attach") return File;
  if (type === "claim" || type === "assign" || type === "release") return Person;
  return Progress;
}

export const proposalLabel = (work: WorkHeader) =>
  work.subjectLabel ? work.title + " · " + work.subjectLabel : work.title;
export const proposalSize = (work: WorkHeader) =>
  work.count + (work.count === 1 ? " krok" : work.count >= 2 && work.count <= 4 ? " kroky" : " kroků");

export const TaskTimeline = memo(function TaskTimeline({
  entries,
  sources,
  root,
  title,
  evidence,
}: {
  entries: TaskEntry[];
  sources: string[];
  root: string;
  title: string;
  evidence?: EvidenceState;
}) {
  return (
    <TaskFeed aria-label="Historie úkolu">
      {entries.map((entry) => {
        const { id, actor, type, time, text, work } = entry;
        const discussion = type === "open" || type === "comment";
        const Icon = eventIcon(entry);
        return (
          <TimelineItem
            key={id}
            data-event={type}
            data-phase={work?.phase}
            marker={
              <span className={discussion ? "avatar" : "node"}>
                {discussion ? actor.type === "agent" ? <Bot /> : actor.name.charAt(0).toUpperCase() : <Icon />}
              </span>
            }
          >
            <article className={discussion ? "discussion" : undefined}>
              <header>
                <span>
                  <strong>{name(actor)}</strong> · {eventLabel(entry)}
                </span>
                <TimelineTime value={time} />
              </header>
              {text && (type !== "open" || text !== title) && <p>{text}</p>}
              {entry.sources?.map((source) => {
                const doc = evidence?.documents.find((d) => d.id === source);
                if (!sources.includes(source) || doc?.status === "archived") return <p key={source}>Odstraněný podklad</p>;
                if (!doc || !evidence) return null;
                return (
                  <Link key={source} to={root + "/inbox/" + source}>
                    <File />
                    {docLabel(doc, evidence)}
                  </Link>
                );
              })}
              {work && (
                <Link to={root + "/task/changes/" + work.id + "?revision=" + work.revision}>
                  {proposalLabel(work)} · v{work.revision} · {proposalSize(work)}
                </Link>
              )}
            </article>
          </TimelineItem>
        );
      })}
    </TaskFeed>
  );
});

const TaskFeed = styled(Timeline)({
  "--rail-width": "34px",
  "--marker-center": "17px",
  "--connector": "#e5e9f4",
  "& .avatar, & .node": {
    position: "relative",
    display: "grid",
    placeItems: "center",
    borderRadius: "50%",
    boxShadow: "0 0 0 4px white",
    fontWeight: 650,
  },
  "& .avatar": { width: 34, height: 34, background: "#eceaff", color: "#5146ca" },
  "& .node": { width: 26, height: 26, margin: 4, background: "#eff2f8", color: "#62708d" },
  "& [data-phase=committed] .node": { background: "#dbf6ed", color: "#157860" },
  "& [data-phase=review] .node": { background: "#fff2d6", color: "#915809" },
  "& svg": { fontSize: 16 },
  "& article": { minWidth: 0, paddingBlock: 6 },
  "& .discussion": { border: "1px solid #e1e5f1", padding: "12px 14px", borderRadius: 10 },
  "& header": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "baseline",
    gap: "3px 12px",
    color: "#596780",
    fontSize: 13,
    lineHeight: "21px",
  },
  "& strong": { color: "#202944", fontSize: 14 },
  "& time": { marginLeft: "auto" },
  "&& p": { marginTop: 8, fontSize: 14, color: "#222d44", whiteSpace: "pre-wrap" },
  "& a": {
    display: "flex",
    width: "fit-content",
    alignItems: "center",
    gap: 5,
    marginTop: 6,
    color: "#5146ca",
    textDecoration: "none",
    fontSize: 13,
  },
  "& a:hover": { textDecoration: "underline" },
  "@media(max-width:600px)": { "& time": { marginLeft: 0 }, "& .discussion": { padding: 10 } },
});
