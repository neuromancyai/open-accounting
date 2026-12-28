import { memo, useMemo, useState } from "react";
import {
  Alert,
  Autocomplete,
  Button,
  createFilterOptions,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  type PopperProps,
  TextField,
} from "@mui/material";
import { styled } from "@mui/material/styles";
import Checked from "@mui/icons-material/CheckBoxRounded";
import Unchecked from "@mui/icons-material/CheckBoxOutlineBlankRounded";
import Close from "@mui/icons-material/CloseRounded";
import type { EvidenceState } from "@open-accounting/ontology";
import { labels } from "./EvidenceView.js";
import { AttachmentIcon, fileSize } from "./TaskAttachments.js";
import { api, type Scope } from "./state.js";
import { errorText } from "./messages.js";
import { border, theme } from "./theme.js";

type Props = {
  scope: Scope;
  attached?: string[];
  sources: string[];
  capacity: number;
  disabled: boolean;
  choose: (ids: string[]) => void;
};

type Source = { id: string; name: string; detail: string; search: string };
const filter = createFilterOptions<Source>({ trim: true, stringify: (item) => item.search });

function availableSources(state: EvidenceState, attached?: string[]) {
  const excluded = new Set(attached);
  const files = new Map(state.artifacts.map((file) => [file.id, file]));
  return state.documents
    .filter((doc) => doc.status !== "archived" && !excluded.has(doc.id))
    .reverse()
    // Keep uploaded files first when a filename also matches a document title.
    .sort((a, b) => Number(!a.files.length) - Number(!b.files.length))
    .map(({ id, data, files: ids }) => {
      const names = ids.map((key) => files.get(key)?.name).filter(Boolean);
      const file = files.get(ids[0]);
      const label = [labels[data.kind], data.number].filter(Boolean).join(" ");
      const name = file?.name ?? label;
      const detail = [
        file && data.kind !== "unknown" && label,
        ...names.slice(1),
        data.date,
        file && names.length === 1 && fileSize(file.size),
      ]
        .filter(Boolean)
        .join(" · ");
      return { id, name, detail, search: file ? [...names, data.number].join(" ") : label };
    });
}

// Keep the results in the dialog's layout and focus trap, with MUI handling keyboard navigation.
function Results({ children }: PopperProps) {
  return <div className="results">{typeof children === "function" ? children({ placement: "bottom" }) : children}</div>;
}

export const TaskSourcePicker = memo(function TaskSourcePicker(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="small" type="button" aria-haspopup="dialog" disabled={props.disabled} onClick={() => setOpen(true)}>
        Z podkladů
      </Button>
      {open && <PickerDialog {...props} close={() => setOpen(false)} />}
    </>
  );
});

function PickerDialog({ scope, attached, sources, capacity, disabled, choose, close }: Props & { close: () => void }) {
  const [draft, setDraft] = useState(sources);
  const { currentData, error, refetch } = api.useEvidenceQuery(scope, { refetchOnMountOrArgChange: true });
  const options = useMemo(() => (currentData ? availableSources(currentData, attached) : []), [currentData, attached]);
  const byId = useMemo(() => new Map(options.map((item) => [item.id, item])), [options]);
  const selected = useMemo(() => draft.flatMap((id) => byId.get(id) ?? []), [byId, draft]);
  const full = selected.length >= capacity;
  return (
    <Picker open onClose={close} fullWidth maxWidth="sm" aria-labelledby="source-picker-title">
      <DialogTitle id="source-picker-title">
        Vybrat podklady
        <IconButton aria-label="Zavřít" onClick={close} size="small">
          <Close />
        </IconButton>
      </DialogTitle>
      <DialogContent>
        {error ? (
          <Alert severity="error" action={<Button onClick={refetch}>Zkusit znovu</Button>}>
            {errorText(error)}
          </Alert>
        ) : (
          <Autocomplete<Source, true>
            multiple
            open
            autoHighlight
            disableCloseOnSelect
            forcePopupIcon={false}
            clearOnBlur={false}
            clearText="Vymazat výběr"
            size="small"
            slots={{ popper: Results }}
            slotProps={{ paper: { elevation: 0 } }}
            loading={!currentData}
            loadingText="Načítám podklady…"
            noOptionsText={options.length ? "Žádné podklady neodpovídají hledání" : "Žádné další podklady"}
            options={options}
            filterOptions={filter}
            getOptionLabel={(item) => item.name}
            getOptionKey={(item) => item.id}
            getOptionDisabled={(item) => full && !selected.includes(item)}
            value={selected}
            onChange={(_, items) => setDraft(items.map((item) => item.id))}
            onClose={(_, reason) => {
              if (reason === "escape") close();
            }}
            renderInput={(params) => <TextField {...params} autoFocus label="Hledat podle názvu" />}
            renderOption={({ key, ...props }, item, { selected }) => (
              <li key={key} {...props}>
                <span className="icon">
                  <AttachmentIcon name={item.name} />
                </span>
                <span className="info" title={[item.name, item.detail].filter(Boolean).join(" · ")}>
                  <strong>{item.name}</strong>
                  {item.detail && <small>{item.detail}</small>}
                </span>
                {selected ? <Checked color="primary" /> : <Unchecked className="unchecked" />}
              </li>
            )}
          />
        )}
        {full && !error && <small>K jednomu úkolu lze připojit nejvýše 64 podkladů</small>}
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>Zrušit</Button>
        <Button
          variant="contained"
          disabled={
            disabled || !!error || !currentData || selected.length > capacity || (!sources.length && !selected.length)
          }
          onClick={() => {
            choose(selected.map((item) => item.id));
            close();
          }}
        >
          {selected.length ? `Připojit (${selected.length})` : sources.length ? "Odebrat vše" : "Připojit"}
        </Button>
      </DialogActions>
    </Picker>
  );
}

const Picker = styled(Dialog)({
  "& .MuiDialogTitle-root": {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    fontSize: 19,
    fontWeight: 650,
    paddingBottom: 8,
  },
  "&& .MuiDialogContent-root": { paddingBlock: "10px 0" },
  "& .MuiAutocomplete-inputRoot": { maxHeight: 116, overflowY: "auto" },
  "& .MuiAutocomplete-tag": { color: theme.palette.primary.main, background: "#eeedff" },
  "& .results": { marginBlock: 12, height: "clamp(140px, 40dvh, 305px)" },
  "& .results .MuiAutocomplete-paper": { height: "100%" },
  "& .MuiAutocomplete-noOptions": { height: "100%", display: "grid", placeItems: "center", textAlign: "center" },
  "& .MuiAutocomplete-listbox": { maxHeight: "100%", padding: 0 },
  "& .MuiAutocomplete-listbox .MuiAutocomplete-option": {
    padding: "9px 12px",
    marginBottom: 3,
    gap: 12,
    borderRadius: 9,
    "&.Mui-focused": { background: "#f5f6fb" },
    "&[aria-selected=true]": { background: "#eeedff" },
    "&.Mui-focusVisible": { outline: "2px solid #a7a0ed", outlineOffset: -2 },
  },
  "& .icon": {
    display: "grid",
    placeItems: "center",
    width: 36,
    height: 40,
    borderRadius: 8,
    color: theme.palette.primary.main,
    background: "#f1f0ff",
  },
  "& .info": { flex: 1, minWidth: 0 },
  "& .info strong, & .info small": { display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  "& .info strong": { fontSize: 14, fontWeight: 600 },
  "& .info small": { fontSize: 12 },
  "& .unchecked": { color: "#b1bad0" },
  "& .MuiDialogActions-root": { borderTop: border, padding: "14px 24px" },
  "@media (max-width: 600px)": {
    "& .MuiDialogTitle-root, & .MuiDialogContent-root, & .MuiDialogActions-root": { paddingInline: 16 },
  },
});
