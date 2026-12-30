import { useId, useState } from "react";
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Radio } from "@mui/material";
import { styled } from "@mui/material/styles";
import Warning from "@mui/icons-material/WarningAmberRounded";
import type { RecognitionDifference } from "@open-accounting/cloud";
import { EvidenceKind } from "@open-accounting/ontology";
import { labels } from "./EvidenceView.js";
import { ObservationInput } from "./ObservationInput.js";
import { border, theme } from "./theme.js";

export type FieldReview = {
  warnings: ReadonlyMap<string, RecognitionDifference>;
  open: (name: string, label: string) => void;
  disabled: boolean;
};

type Field = { name: string; label: string };

export function RecognitionWarning({ name, label, review }: Field & { review: FieldReview }) {
  const title = "Nesrovnalost při rozpoznávání · " + label;
  return (
    <Trigger
      type="button"
      size="small"
      disabled={review.disabled}
      data-uncertainty={name}
      title={title}
      aria-label={title}
      aria-haspopup="dialog"
      onClick={(event) => {
        event.stopPropagation();
        review.open(name, label);
      }}
    >
      <Warning />
    </Trigger>
  );
}

type DialogProps = Field & {
  difference: RecognitionDifference;
  choose: (value: string | null) => void;
  close: () => void;
};

export function RecognitionDialog({ name, label, difference, choose, close }: DialogProps) {
  const title = useId();
  const isKind = name === "kind";
  const required = name.endsWith(".description");
  // Undefined means no selection yet. Null is an explicitly selected empty reading.
  const [choice, setChoice] = useState<string | null>();
  const value = choice ?? (isKind ? "unknown" : "");
  const empty = isKind ? value === "unknown" : !value.trim();
  const maxLength = name === "note" ? 4000 : 200;
  const tooLong = value.length > maxLength;

  return (
    <ReviewDialog open maxWidth="sm" onClose={close} aria-labelledby={title}>
      <DialogTitle id={title}>
        <Warning />
        {label}
      </DialogTitle>
      <DialogContent role="radiogroup" aria-label="Přepisy">
        {difference.values.map((reading, i) => {
          const kind = isKind && EvidenceKind.safeParse(reading).data;
          return (
            <Reading key={i}>
              <Radio name={title} value={i} size="small" checked={choice === reading} onChange={() => setChoice(reading)} />
              <span>
                <small>Čtení {i + 1}</small>
                {reading === null ? <em>Prázdné</em> : kind ? labels[kind] : reading}
              </span>
            </Reading>
          );
        })}
      </DialogContent>
      <div className="result">
        <ObservationInput
          field={name}
          label="Výsledná hodnota"
          value={value}
          onChange={(event) => setChoice(event.target.value)}
          error={tooLong}
          helperText={tooLong ? "Nejvýše " + maxLength + " znaků" : required && empty ? "Vyplňte popis nebo odstraňte položku." : undefined}
          slotProps={{ inputLabel: { shrink: true } }}
        />
      </div>
      <DialogActions>
        <Button onClick={close}>Zrušit</Button>
        <Button
          variant="contained"
          disabled={tooLong || (required && empty)}
          onClick={() => choose(empty ? null : value)}
        >
          Použít
        </Button>
      </DialogActions>
    </ReviewDialog>
  );
}

const Trigger = styled(IconButton)({
  width: 30,
  height: 30,
  color: "#a15c00",
  "& svg": { fontSize: 19 },
  "&:hover, &.Mui-focusVisible": { background: "#ffedc5" },
  "&.Mui-focusVisible": { outline: "2px solid currentColor", outlineOffset: -2 },
});

const ReviewDialog = styled(Dialog)({
  "& .MuiDialog-paper": { borderRadius: 16 },
  "& .MuiDialogTitle-root": {
    display: "flex", alignItems: "center", gap: 10, fontSize: 19, fontWeight: 650, padding: "20px 24px 8px",
    "& svg": { color: "#a15c00", fontSize: 22 },
  },
  "& .MuiDialogContent-root": { paddingBottom: 16 },
  "& .result": { padding: "20px 24px 0", borderTop: border },
  "& .MuiDialogActions-root": { padding: "16px 24px 20px", flexWrap: "wrap", rowGap: 6 },
  "@media(max-width: 520px)": {
    "& .MuiDialogTitle-root, & .MuiDialogContent-root, & .result, & .MuiDialogActions-root": { paddingInline: 16 },
  },
  "@media(max-height: 520px)": {
    "& .MuiDialog-paper": { display: "block", overflowY: "auto" },
  },
});

const Reading = styled("label")({
  display: "flex",
  alignItems: "flex-start",
  cursor: "pointer",
  gap: 12,
  width: "100%",
  border,
  borderRadius: 10,
  padding: "12px 14px",
  fontSize: 14,
  textAlign: "left",
  lineHeight: 1.5,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  "& + &": { marginTop: 10 },
  "& small": { display: "block", marginBottom: 4, fontSize: 13, fontWeight: 600 },
  "& em": { color: theme.palette.text.secondary },
  "& .MuiRadio-root": { padding: 0 },
  "& .MuiRadio-root:not(.Mui-checked)": { color: "#8a96aa" },
  "&:hover": { background: "#f7f8fc" },
  "&:has(:focus-visible)": { outline: "2px solid " + theme.palette.primary.main, outlineOffset: 2 },
  "&:has(:checked)": {
    background: "#f4f3ff",
    borderColor: theme.palette.primary.main,
    "& small": { color: theme.palette.primary.main },
  },
});
