import { memo, useMemo } from "react";
import Upload from "@mui/icons-material/CloudUploadOutlined";
import Edit from "@mui/icons-material/DriveFileRenameOutlineRounded";
import Status from "@mui/icons-material/SwapHorizRounded";
import Link from "@mui/icons-material/LinkRounded";
import Unlink from "@mui/icons-material/LinkOffRounded";
import Review from "@mui/icons-material/RateReviewOutlined";
import Document from "@mui/icons-material/DescriptionOutlined";
import Sparkles from "@mui/icons-material/AutoAwesomeOutlined";
import type { Library } from "@open-accounting/cloud";
import type { DocumentRow, EvidenceDocument, EvidenceEntry, EvidenceState } from "@open-accounting/ontology";
import { api, type Scope } from "./state.js";
import { eventNames, labels, targetLabel } from "./EvidenceView.js";
import { completedScans } from "./EvidenceRecognition.js";
import { fieldLabels, lineLabels } from "./ObservationFields.js";
import { Timeline, TimelineItem, TimelineSection, TimelineTime } from "./Timeline.js";

type Action = EvidenceEntry["action"];
const actions = {
  upload: ["Nahrání originálu", Upload],
  capture: ["Ruční zadání", Edit],
  revise: ["Úprava údajů", Edit],
  correct: ["Oprava údajů", Edit],
  review: ["Změna stavu", Status],
  link: ["Propojení", Link],
  unlink: ["Zrušení vazby", Unlink],
  propose: ["Návrh vazby", Link],
  decide: ["Posouzení návrhu", Review],
  register: ["Záznam události", Document],
  generate: ["Vygenerování", Document],
  invoice: ["Faktura z plnění", Document],
} satisfies Record<Action["type"], [string, typeof Document]>;
const statuses = { pending: "Obnoveno", reviewed: "Přepis zkontrolován", archived: "Podklad odstraněn" };

function details(action: Action, state: EvidenceState, records: DocumentRow[]) {
  switch (action.type) {
    case "upload":
      return null;
    case "review":
      return statuses[action.status];
    case "link":
    case "unlink":
    case "propose":
      return (
        <span title={action.target.id}>
          {targetLabel(action.target, state, records)}
          {action.type === "propose" && " · " + action.reason}
        </span>
      );
    case "decide": {
      const proposal = state.proposals.find((p) => p.id === action.proposal);
      return [action.accept ? "Přijato" : "Odmítnuto", proposal && targetLabel(proposal.target, state, records)]
        .filter(Boolean)
        .join(" · ");
    }
    case "register":
      return eventNames[action.event.kind] + " " + action.event.number;
    case "generate":
      return labels[action.format] + " " + action.number;
    case "invoice":
      return targetLabel({ type: "record", id: action.record }, state, records);
    case "correct":
      return [
        ...Object.entries(action.changes).map(([field, value]) => {
          if (field === "kind" && action.changes.kind) return "Typ dokumentu · " + labels[action.changes.kind];
          return fieldLabels[field as keyof typeof fieldLabels] + " · " + (value || "vymazáno");
        }),
        ...(action.lineChanges ?? []).flatMap(({ index, changes }) =>
          Object.entries(changes).map(([field, value]) =>
            ["Položka " + (index + 1), lineLabels[field as keyof typeof lineLabels], value || "vymazáno"].join(" · "),
          ),
        ),
        ...(action.removedLines ?? []).map((i) => "Odstraněna položka " + (i + 1)),
        ...(action.addedLines ?? []).map((line) => "Přidána položka · " + line.description),
      ].join("\n");
    case "capture":
    case "revise": {
      const d = action.data;
      return [labels[d.kind], d.number, d.date, d.amount, d.seller, d.buyer, d.issuer, d.recipient, d.note]
        .filter(Boolean)
        .join(" · ");
    }
  }
}

type Props = {
  doc: EvidenceDocument;
  state: EvidenceState;
  records: DocumentRow[];
  library?: Library;
  scope: Scope;
  readonly: boolean;
};

export const EvidenceTimeline = memo(function EvidenceTimeline({
  doc,
  state,
  records,
  library,
  scope,
  readonly,
}: Props) {
  const { currentData: members } = api.useTaskMembersQuery(scope, { skip: readonly });
  const timeline = useMemo(() => {
    const proposals = new Set(state.proposals.filter((p) => p.document === doc.id).map((p) => p.id));
    const events = state.history
      .filter(
        ({ id, action }) =>
          id === doc.id ||
          ("document" in action && action.document === doc.id) ||
          (action.type === "decide" && proposals.has(action.proposal)),
      )
      .reverse();
    const scans = completedScans(doc, state, library);
    return [...events, ...scans].sort((a, b) => b.at - a.at);
  }, [doc, state, library]);

  return (
    <TimelineSection>
      <h2>Události</h2>
      <Timeline aria-label="Historie podkladu">
        {timeline.map((entry) => {
          const scan = "file" in entry;
          const [label, Icon] = scan
            ? [labels[entry.data.kind ?? "unknown"], entry.ai ? Sparkles : Document]
            : actions[entry.action.type];
          const author = scan
            ? entry.ai
              ? "AI zpracování"
              : "Údaje z ISDOC"
            : (members?.find((person) => person.id === entry.actor)?.name ?? entry.actor.slice(0, 8));
          const detail = scan ? null : details(entry.action, state, records);
          return (
            <TimelineItem
              key={scan ? "scan-" + entry.file : entry.id}
              data-event={scan ? "recognition" : entry.action.type}
            >
              <div className="event">
                <TimelineTime value={entry.at} />
                <Icon />
                <div>
                  <strong title={scan ? undefined : entry.actor}>{author}</strong> · {label}
                  {detail && <div className="details">{detail}</div>}
                </div>
              </div>
            </TimelineItem>
          );
        })}
      </Timeline>
    </TimelineSection>
  );
});
