import { Tooltip } from "@mui/material";
import { styled } from "@mui/material/styles";
import Pending from "@mui/icons-material/AccessTimeRounded";
import Sparkles from "@mui/icons-material/AutoAwesomeOutlined";
import Edit from "@mui/icons-material/Edit";
import ErrorIcon from "@mui/icons-material/ErrorOutlineRounded";
import Warning from "@mui/icons-material/WarningAmberRounded";
import type { Library, RecognitionDifference, RecognitionView } from "@open-accounting/cloud";
import type { EvidenceDocument, EvidenceKind, EvidenceState, Observation } from "@open-accounting/ontology";
import { documentIcons } from "./documentIcons.js";
import { labels } from "./EvidenceView.js";

const icons = { pending: Pending, done: Sparkles, partial: Warning, manual: Edit, error: ErrorIcon };
export type Recognition = { status: keyof typeof icons; label: string; differences?: RecognitionDifference[] };
export function differencesLabel(count: number) {
  return count + " " + (count === 1 ? "nesrovnalost" : count < 5 ? "nesrovnalosti" : "nesrovnalostí");
}
const errors = {
  unsupported: "Tento formát zatím neumíme rozpoznat",
  unconfigured: "Rozpoznávání pomocí AI není nastavené",
  failed: "Soubor se nepodařilo rozpoznat",
  legacy: "Starší soubor bez rozpoznaných údajů",
};

export function isPending(view?: RecognitionView) {
  return view?.status === "queued" || view?.status === "processing";
}

// An attachment belongs to its own upload. Only the original seeds the editable observation.
export function recognitionIndex(state: EvidenceState, library?: Library) {
  const pending = new Set(state.pendingFiles);
  const corrected = new Set<string>();
  const originals = new Map<string, string>();
  const owner = new Map<string, string>();
  for (const { id, action } of state.history) {
    if (action.type === "upload") {
      originals.set(id, action.file.id);
      owner.set(action.file.id, id);
    }
    if (action.type === "capture") corrected.add(id);
    if (
      action.type === "revise" ||
      (action.type === "correct" &&
        (Object.keys(action.changes).length ||
          action.lineChanges?.length ||
          action.removedLines?.length ||
          action.addedLines?.length))
    )
      corrected.add(action.document);
  }
  const awaiting = (file: string) => !library || pending.has(file) || isPending(library.recognition[file]);
  function recognition({ id, files, unresolved, status }: EvidenceDocument): Recognition | undefined {
    if (status === "archived") return;
    const file = originals.get(id);
    const view = file ? library?.recognition[file] : undefined;
    if (files.some(awaiting)) {
      return {
        status: "pending",
        label: view && view.status === "queued" ? "Čeká na rozpoznání" : "Probíhá rozpoznávání",
      };
    }
    if (unresolved?.length) {
      const paths = new Set(unresolved);
      const differences = view?.status === "recognized" ? view.comparison?.differences.filter((d) => paths.has(d.path)) : undefined;
      return { status: "partial", label: differencesLabel(paths.size), differences };
    }
    if (corrected.has(id)) return { status: "manual", label: "Ručně upraveno" };
    if (!file) return;
    if (view && view.status === "recognized") {
      return { status: "done", label: view.method === "ai" ? "Rozpoznáno pomocí AI" : "Načteno z ISDOC" };
    }
    const reason = view && view.status !== "queued" && view.status !== "processing" ? view.status : "legacy";
    return { status: "error", label: errors[reason] };
  }
  return { recognition, owner };
}

export function recognitionCaption({ sellerName, buyerName, amount, currency }: Observation) {
  const total =
    amount && currency && !amount.toUpperCase().includes(currency.toUpperCase()) ? amount + " " + currency : amount;
  return [sellerName || buyerName, total].filter(Boolean).join(" · ");
}

// A library poll can finish before the form receives the updated evidence.
export function completedScans(doc: EvidenceDocument, state: EvidenceState, library?: Library) {
  return doc.files.flatMap((file) => {
    const result = library?.recognition[file];
    if (result?.status !== "recognized" || state.pendingFiles?.includes(file)) return [];
    const data = result.comparison ? result.comparison.consensus : result.data;
    return [{ file, at: result.at, ai: result.method === "ai", data }];
  });
}

export function recognitionSearch(doc: EvidenceDocument, state: EvidenceState, library?: Library) {
  return completedScans(doc, state, library).map(({ data }) => {
    const { lines, ...fields } = data;
    return [labels[fields.kind ?? "unknown"], ...Object.values(fields), ...(lines ?? []).flatMap(Object.values)].join(" ");
  });
}

export function DocumentIcon({ kind }: { kind: EvidenceKind }) {
  const Icon = documentIcons[kind];
  return (
    <Tooltip title={labels[kind]} arrow>
      <span className="icon" role="img" aria-label={labels[kind]} data-document-icon={kind}>
        <Icon fontSize="small" />
      </span>
    </Tooltip>
  );
}

export function DocumentTitle({ title, recognition }: { title: string; recognition?: Recognition }) {
  const Icon = recognition && icons[recognition.status];
  return (
    <Title data-document-title>
      <span title={title}>{title}</span>
      {recognition && Icon && (
        <Tooltip title={recognition.label} arrow>
          <span role="img" aria-label={recognition.label} data-recognition-icon={recognition.status}>
            <Icon fontSize="inherit" />
          </span>
        </Tooltip>
      )}
    </Title>
  );
}

const Title = styled("span")(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  gap: 6,
  "& > :first-child": { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  "& [data-recognition-icon]": {
    display: "inline-flex",
    flexShrink: 0,
    fontSize: 16,
    color: theme.palette.primary.main,
  },
  "& [data-recognition-icon=pending]": { color: theme.palette.text.secondary },
  "& [data-recognition-icon=partial]": { color: "#ab6300" },
  "& [data-recognition-icon=manual]": { color: theme.palette.action.active },
  "& [data-recognition-icon=error]": { color: theme.palette.error.main },
}));
