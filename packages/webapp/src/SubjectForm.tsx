import { useCallback, useEffect, useState } from "react";
import { Controller, useController, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { identifySubject, type SubjectIdentity } from "@open-accounting/ontology";
import { Autocomplete, Button, Radio } from "@mui/material";
import Business from "@mui/icons-material/BusinessOutlined";
import Person from "@mui/icons-material/PersonOutline";
import Arrow from "@mui/icons-material/ArrowForward";
import Back from "@mui/icons-material/ArrowBack";
import { identityErrors, type IdentityField } from "@open-accounting/cloud/onboarding";
import type { RegistrySuggestion } from "@open-accounting/cloud";
import { LoaderButton } from "./LoaderButton.js";
import { api, useAppDispatch } from "./state.js";
import { ValidationField } from "./ValidationField.js";
import { errorText } from "./messages.js";
import {
  editIdentity,
  fillMatch,
  searchTarget,
  suggest,
  type SearchField,
  type SearchTarget,
  type Subjects,
} from "./subjectDraft.js";
import { styled } from "@mui/material/styles";
import { theme } from "./theme.js";
import { FormActions, SetupForm } from "./Setup.styles.js";

const BusinessKinds = styled("div")({
  marginBottom: 10,
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: 16,
  "& label": {
    cursor: "pointer",
    background: "#fff",
    border: "1px solid #d5daea",
    borderRadius: 12,
    padding: "11px 14px",
    display: "flex",
    alignItems: "center",
    gap: 10,
  },
  "& label:hover, & label:focus-within": { borderColor: theme.palette.primary.main },
  "& label.chosen": {
    boxShadow: `inset 0 0 0 1px ${theme.palette.primary.main}`,
    borderColor: theme.palette.primary.main,
    background: "#f6f5ff",
  },
  "& label > svg": { color: theme.palette.primary.main, fontSize: 26 },
  "& .MuiRadio-root": { marginLeft: "auto", padding: 4 },
  "& b": { fontWeight: 620 },
  "@media (max-width: 600px)": {
    gap: 8,
    "& label": { padding: "10px 8px", gap: 5 },
    "& label > svg": { fontSize: 21 },
  },
});

const IdentityPair = styled("div")({
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: 16,
  "@media (max-width: 600px)": { gap: 10 },
});

const IdentityForm = styled(SetupForm)({
  position: "relative",
  "& .setup-suggestions:empty": { display: "none" },
  "& .setup-suggestions.MuiPaper-root": {
    marginBlock: 5,
    border: "1px solid #d5daea",
    borderRadius: 10,
    boxShadow: "0 8px 26px #1922371c",
  },
  "& .setup-suggestions .MuiAutocomplete-listbox": {
    padding: 4,
    maxHeight: "min(260px, 36dvh)",
    overscrollBehavior: "contain",
  },
  "& .setup-suggestions .MuiAutocomplete-option[data-match]": {
    flexDirection: "column",
    alignItems: "flex-start",
    justifyContent: "center",
    minHeight: 56,
    padding: "8px 10px",
    gap: 2,
    borderRadius: 6,
    fontSize: 14,
    overflowWrap: "anywhere",
  },
  "& .setup-suggestions .MuiAutocomplete-option.Mui-focused": { background: "#f0efff" },
  "& .setup-suggestions b": { fontWeight: 600 },
  "& .setup-suggestions small": { fontSize: 13 },
});

const kinds = [
  { value: "osvc", title: "OSVČ", icon: Person },
  { value: "company", title: "Firma", icon: Business },
] as const;
type Search = { field: SearchField; target: SearchTarget; start?: number };

export function SubjectForm({
  username,
  initial,
  back,
  next,
}: {
  username: string;
  initial: Subjects;
  back?: (subjects: Subjects) => void;
  next: (subjects: Subjects) => void;
}) {
  const [subjects, setSubjects] = useState(initial);
  const { kind } = subjects;
  const draft = subjects[kind];
  const { suggestions, notice } = draft;
  const {
    control,
    handleSubmit,
    reset,
    getValues,
    setValue,
    formState: { isSubmitted },
  } = useForm<SubjectIdentity>({
    defaultValues: { ...draft.fields, kind },
    resolver: zodResolver(identifySubject.schema),
    mode: "onTouched",
  });
  const { field: name, fieldState: nameState } = useController({ control, name: "name" });
  // Read the latest manual edits when a delayed registry response arrives.
  const currentDraft = useCallback(
    () => ({
      ...draft,
      fields: { ...draft.fields, ...getValues(), kind },
    }),
    [getValues, draft, kind],
  );

  const update = useCallback(
    (updated: Subjects[typeof kind]) => {
      for (const key of ["name", "ico", "dic", "seat"] as const) {
        if (getValues(key) !== updated.fields[key]) setValue(key, updated.fields[key], { shouldValidate: true });
      }
      setSubjects((current) => ({ ...current, [kind]: updated }));
    },
    [getValues, setValue, kind],
  );
  const options = suggestions?.matches ?? [];
  const [pending, setPending] = useState<Search>();
  const dispatch = useAppDispatch();

  useEffect(() => {
    if (!pending) return;
    const { field, target, start } = pending;
    let cancelled = false;
    let abort: (() => void) | undefined;
    async function run() {
      const request =
        "ico" in target
          ? dispatch(api.endpoints.lookup.initiate({ username, ico: target.ico }, { track: false }))
          : dispatch(
              api.endpoints.searchAres.initiate(
                { username, filter: { name: target.name, start: start ?? 0 } },
                { track: false },
              ),
            );
      abort = request.abort;
      try {
        const data = await request.unwrap();
        if (cancelled) return;
        const results = "matches" in data ? data : { matches: [data], total: 1, next: null };
        update(suggest(currentDraft(), field, results, start));
      } catch (error) {
        if (cancelled) return;
        setSubjects((current) => ({
          ...current,
          [kind]: { ...current[kind], notice: { field, message: errorText(error) } },
        }));
      } finally {
        if (!cancelled) setPending(undefined);
      }
    }
    const timer = setTimeout(run, start === undefined ? 400 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      abort?.();
    };
  }, [pending, kind, username, dispatch, currentDraft, update]);

  function edit(field: SearchField, value: string) {
    const updated = editIdentity(currentDraft(), field, value);
    update(updated);
    const target = searchTarget(updated.fields, field);
    setPending(target ? { field, target } : undefined);
  }

  function more() {
    if (pending || !draft.nameSearch || suggestions?.next == null) return;
    setPending({ field: "name", target: { name: draft.nameSearch.term }, start: suggestions.next });
  }

  function feedback(field: IdentityField, value: string, formatError?: string) {
    if (pending && field !== "seat") return {};
    if (notice?.field === field) return { error: true, helperText: notice.message };
    if (draft.match) {
      const current = { ...draft.fields, kind, [field]: value };
      const problem = identityErrors(current, draft.match)[field];
      if (problem === "registry-incomplete") return { issue: problem };
      return { issue: formatError ?? problem };
    }
    if (formatError) return { issue: formatError };
    if (isSubmitted && field === "name" && value.trim()) return { issue: "unconfirmed-subject" };
    return {};
  }

  return (
    <IdentityForm
      className="setup-form setup-subject"
      aria-label="Subjekt"
      autoComplete="off"
      noValidate
      onSubmit={handleSubmit((identity) => {
        if (pending) return;
        if (!draft.match || notice) {
          // A cancelled or failed lookup can be retried without retyping the IČO.
          setPending({ field: "ico", target: { ico: identity.ico } });
          return;
        }
        if (Object.keys(identityErrors(identity, draft.match)).length) return;
        next({ ...subjects, [kind]: { ...draft, fields: { ...draft.fields, ...identity } } });
      })}
    >
      <BusinessKinds role="radiogroup" aria-label="Typ subjektu">
        {kinds.map(({ value, title, icon: Icon }) => (
          <label key={value} className={kind === value ? "chosen" : ""}>
            <Icon />
            <b>{title}</b>
            <Radio
              size="small"
              name="kind"
              value={value}
              checked={kind === value}
              onChange={() => {
                setPending(undefined);
                setSubjects({ ...subjects, [kind]: currentDraft(), kind: value });
                reset({ ...subjects[value].fields, kind: value });
              }}
            />
          </label>
        ))}
      </BusinessKinds>
      <Autocomplete<RegistrySuggestion, false, false, true>
        key={kind}
        freeSolo
        openOnFocus
        disablePortal
        disableListWrap
        size="small"
        value={null}
        inputValue={name.value}
        options={options}
        filterOptions={(matches) => matches}
        forcePopupIcon={options.length > 0}
        clearText="Vymazat"
        openText="Zobrazit shody v ARES"
        closeText="Zavřít nabídku"
        getOptionKey={(item) => (typeof item === "string" ? item : item.ico)}
        getOptionLabel={(item) => (typeof item === "string" ? item : item.name + " · IČO " + item.ico)}
        onInputChange={(_, text, reason) => {
          if (reason === "input" || reason === "clear") {
            name.onChange(text);
            edit("name", text);
          }
        }}
        onChange={(_, match) => {
          if (!match || typeof match === "string") return;
          setPending(undefined);
          update(fillMatch(currentDraft(), match));
        }}
        onHighlightChange={(_, item, reason) => {
          if (reason === "keyboard" && item && item === options.at(-1)) more();
        }}
        slotProps={{
          popper: { style: { width: "100%" } },
          paper: { className: "setup-suggestions" },
          listbox: {
            "aria-label": "Shody v ARES",
            onScroll: ({ currentTarget: list }) => {
              if (list.scrollHeight - list.scrollTop - list.clientHeight < 16) more();
            },
          },
        }}
        renderOption={({ key, ...props }, match) => (
          <li key={key} {...props} data-match={match.ico}>
            <b>{match.name}</b>
            <small>
              IČO {match.ico} · {match.seat}
            </small>
          </li>
        )}
        renderInput={(params) => (
          <ValidationField
            {...params}
            name={name.name}
            inputRef={name.ref}
            onBlur={name.onBlur}
            {...feedback("name", name.value, nameState.error?.message)}
            label={kind === "osvc" ? "Jméno podnikatele" : "Název firmy"}
            required
            autoFocus={initial.kind === kind && !draft.fields.ico && options.length > 1}
          />
        )}
      />
      <IdentityPair className="setup-pair">
        {(["ico", "dic"] as const).map((key) => (
          <Controller
            key={key}
            control={control}
            name={key}
            render={({ field: { ref, ...field }, fieldState }) => (
              <ValidationField
                {...field}
                inputRef={ref}
                label={key === "ico" ? "IČO" : "DIČ"}
                required={key === "ico"}
                placeholder={key === "dic" ? "CZ…" : undefined}
                {...feedback(key, field.value, fieldState.error?.message)}
                onChange={(event) => {
                  const value = event.target.value.trim().toUpperCase();
                  field.onChange(value);
                  edit(key, value);
                }}
                slotProps={{ htmlInput: { inputMode: key === "ico" ? "numeric" : "text" } }}
              />
            )}
          />
        ))}
      </IdentityPair>
      <Controller
        control={control}
        name="seat"
        render={({ field: { ref, ...field }, fieldState }) => (
          <ValidationField
            {...field}
            inputRef={ref}
            required
            label="Sídlo"
            {...feedback("seat", field.value, fieldState.error?.message)}
          />
        )}
      />
      <FormActions className="setup-actions">
        {back && (
          <Button startIcon={<Back />} data-action="back" onClick={() => back({ ...subjects, [kind]: currentDraft() })}>
            Zpět
          </Button>
        )}
        <LoaderButton loading={!!pending} endIcon={<Arrow />}>
          Pokračovat
        </LoaderButton>
      </FormActions>
    </IdentityForm>
  );
}
