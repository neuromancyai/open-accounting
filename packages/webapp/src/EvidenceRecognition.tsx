import { Tooltip } from "@mui/material";
import { styled } from "@mui/material/styles";
import Pending from "@mui/icons-material/AccessTimeRounded";
import Sparkles from "@mui/icons-material/AutoAwesomeOutlined";
import Hand from "@mui/icons-material/PanToolRounded";
import ErrorIcon from "@mui/icons-material/ErrorOutlineRounded";
import File from "@mui/icons-material/InsertDriveFileOutlined";
import Order from "@mui/icons-material/AssignmentOutlined";
import Confirmation from "@mui/icons-material/AssignmentTurnedInOutlined";
import Delivery from "@mui/icons-material/LocalShippingOutlined";
import Invoice from "@mui/icons-material/ReceiptLongOutlined";
import Advance from "@mui/icons-material/PendingActionsOutlined";
import AdvanceTax from "@mui/icons-material/PaymentsOutlined";
import FinalInvoice from "@mui/icons-material/CalculateOutlined";
import Correction from "@mui/icons-material/DriveFileRenameOutline";
import Receipt from "@mui/icons-material/ReceiptOutlined";
import Other from "@mui/icons-material/DescriptionOutlined";
import type { Library, RecognitionView } from "@open-accounting/cloud";
import type { EvidenceKind, EvidenceState, Observation } from "@open-accounting/ontology";
import { labels } from "./EvidenceView.js";

const icons = { pending: Pending, done: Sparkles, manual: Hand, error: ErrorIcon };
export type Recognition = { status: keyof typeof icons; label: string };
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
  function recognition(id: string, files: string[]): Recognition | undefined {
    const file = originals.get(id);
    const view = file && library?.recognition[file];
    if (files.some(awaiting)) {
      return {
        status: "pending",
        label: view && view.status === "queued" ? "Čeká na rozpoznání" : "Probíhá rozpoznávání",
      };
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

export function recognitionSearch(view: RecognitionView) {
  if (view.status !== "recognized") return view.classification && labels[view.classification.kind];
  const { lines, ...fields } = view.data;
  return [labels[fields.kind], ...Object.values(fields), ...(lines ?? []).flatMap(Object.values)].join(" ");
}

export const documentIcons = {
  unknown: File,
  order: Order,
  "order-confirmation": Confirmation,
  "delivery-note": Delivery,
  invoice: Invoice,
  advance: Advance,
  "advance-tax": AdvanceTax,
  final: FinalInvoice,
  correction: Correction,
  receipt: Receipt,
  other: Other,
} satisfies Record<EvidenceKind, typeof File>;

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
  "& [data-recognition-icon=manual]": { color: "#147564" },
  "& [data-recognition-icon=error]": { color: theme.palette.error.main },
}));
