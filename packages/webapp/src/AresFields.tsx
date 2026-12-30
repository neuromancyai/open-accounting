import { useCallback, useEffect } from "react";
import { Controller, useController, useFormContext } from "react-hook-form";
import { Autocomplete, Paper } from "@mui/material";
import { styled } from "@mui/material/styles";
import type { Party, SubjectKind } from "@open-accounting/ontology";
import { identityErrors, type IdentityField } from "@open-accounting/cloud/onboarding";
import type { RegistrySuggestion } from "@open-accounting/cloud";
import { api, useAppDispatch } from "./state.js";
import { ValidationField } from "./ValidationField.js";
import { errorText } from "./messages.js";
import {
  editIdentity,
  fillMatch,
  searchTarget,
  suggest,
  type Draft,
  type SearchField,
  type SearchTarget,
} from "./subjectDraft.js";

const IdentityPair = styled("div")({
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: 16,
  "@media (max-width: 600px)": { gap: 10 },
});

export const Suggestions = styled(Paper)({
  "&:empty": { display: "none" },
  "&.MuiPaper-root": {
    marginBlock: 5,
    border: "1px solid #d5daea",
    borderRadius: 10,
    boxShadow: "0 8px 26px #1922371c",
  },
  "& .MuiAutocomplete-listbox": {
    padding: 4,
    maxHeight: "min(260px, 36dvh)",
    overscrollBehavior: "contain",
  },
  "& .MuiAutocomplete-option[data-match]": {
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
  "& .MuiAutocomplete-option.Mui-focused": { background: "#f0efff" },
  "& b": { fontWeight: 600 },
  "& small": { fontSize: 13 },
});

export type AresSearch = { field: SearchField; target: SearchTarget; start?: number };

export function AresFields({
  username,
  draft,
  setDraft,
  pending,
  setPending,
  kind,
  autoFocus,
}: {
  username: string;
  draft: Draft;
  setDraft: (draft: Draft) => void;
  pending?: AresSearch;
  setPending: (search?: AresSearch) => void;
  kind?: SubjectKind;
  autoFocus?: boolean;
}) {
  const {
    control,
    getValues,
    setValue,
    formState: { isSubmitted },
  } = useFormContext<Party>();
  const { suggestions, notice } = draft;
  const { field: name, fieldState: nameState } = useController({ control, name: "name" });

  // Read only the identity fields so a delayed result preserves manual edits and unrelated form data.
  const currentDraft = useCallback(() => {
    const { name, ico = "", dic, seat } = getValues();
    return { ...draft, fields: { ...draft.fields, name, ico, dic, seat } };
  }, [getValues, draft]);

  const update = useCallback(
    (updated: Draft) => {
      for (const key of ["name", "ico", "dic", "seat"] as const) {
        const value = updated.fields[key];
        if ((getValues(key) ?? "") !== value) {
          setValue(key, key === "ico" && !kind && !value ? undefined : value, {
            shouldValidate: true,
            shouldDirty: true,
          });
        }
      }
      setDraft(updated);
    },
    [getValues, setValue, kind, setDraft],
  );
  const options = suggestions?.matches ?? [];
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
        setDraft({ ...currentDraft(), notice: { field, message: errorText(error) } });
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
  }, [pending, username, dispatch, currentDraft, update, setDraft, setPending]);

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
    // ARES is advisory for contacts. Only onboarding requires a confirmed identity.
    if (!kind) {
      if (formatError) return { issue: formatError };
      return { helperText: notice?.field === field ? notice.message : undefined };
    }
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
    <>
      <Autocomplete<RegistrySuggestion, false, false, true>
        key={kind}
        freeSolo
        openOnFocus
        disablePortal={!!kind}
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
        slots={{ paper: Suggestions }}
        slotProps={{
          popper: kind ? { style: { width: "100%" } } : {},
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
            label={kind ? (kind === "osvc" ? "Jméno podnikatele" : "Název firmy") : "Název nebo jméno"}
            required
            autoFocus={autoFocus}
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
                value={field.value ?? ""}
                required={!!kind && key === "ico"}
                placeholder={key === "dic" ? "CZ…" : undefined}
                {...feedback(key, field.value ?? "", fieldState.error?.message)}
                onChange={(event) => {
                  const value = event.target.value.trim().toUpperCase();
                  field.onChange(key === "ico" && !kind && !value ? undefined : value);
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
    </>
  );
}
