import { useEffect, useEffectEvent, useState } from "react";
import { Autocomplete, CircularProgress } from "@mui/material";
import type { RegistryResults, RegistrySuggestion } from "@open-accounting/cloud";
import { Dic, Ico, type EconomicSubject } from "@open-accounting/ontology";
import { Suggestions } from "./AresFields.js";
import { ValidationField } from "./ValidationField.js";
import { api, useAppDispatch, type Scope } from "./state.js";
import { errorText } from "./messages.js";
import { searchName } from "./subjectDraft.js";

type Props = {
  scope: Scope;
  initial?: string;
  onSelect: (subject: EconomicSubject) => void;
};

const unknownDic = "Podle tohoto DIČ nelze určit subjekt. Zadejte IČO nebo název.";
const optionLabel = (item: RegistrySuggestion | string) =>
  typeof item === "string" ? item : item.name + " · IČO " + item.ico;

export function ContactSearch({ scope: { company, username }, initial = "", onSelect }: Props) {
  const dispatch = useAppDispatch();
  const select = useEffectEvent(onSelect);
  const [input, setInput] = useState<string | RegistrySuggestion>(initial);
  const [start, setStart] = useState(0);
  const [results, setResults] = useState<RegistryResults>();
  const [loading, setLoading] = useState<"search" | "details" | null>(null);
  const [notice, setNotice] = useState("");

  const options = results?.matches ?? [];
  const selected = typeof input === "string" ? null : input;
  const status = loading === "details" ? "Načítám údaje o subjektu…" : "Vyhledávám v ARES…";

  useEffect(() => {
    // A selected option already identifies the subject. Only typed text needs a name search.
    const identifier = typeof input === "string" ? input.replace(/\s+/gu, "").toUpperCase() : input.ico;
    const ico = Ico.safeParse(identifier).data;
    const dic = Dic.safeParse(identifier).data;
    const name = typeof input === "string" && !/^(CZ)?\d+$/.test(identifier) ? searchName(input) : "";
    if (!name && !ico && !dic) return;
    let active = true;
    let abort: (() => void) | undefined;
    async function run() {
      const scope = { company, username };
      const request = name
        ? dispatch(api.endpoints.searchAres.initiate({ username, filter: { name, start, contact: true } }, { track: false }))
        : dispatch(
            api.endpoints.contactRegistry.initiate(
              ico ? { scope, ico } : { scope, dic: dic! },
              { subscribe: false },
            ),
          );
      abort = request.abort;
      try {
        const data = await request.unwrap();
        if (!active) return;
        if ("matches" in data) {
          if (!data.matches.length && !start) setNotice("Žádná shoda v ARES");
          setResults((previous) => {
            if (!start || !previous) return data;
            const matches = new Map(previous.matches.map((item) => [item.ico, item]));
            for (const item of data.matches) matches.set(item.ico, item);
            return { ...data, matches: [...matches.values()] };
          });
        } else {
          // The address book opens the detail page by IČO even after a DIČ search.
          if (dic) dispatch(api.util.upsertQueryEntries([
            { endpointName: "contactRegistry", arg: { scope, ico: data.registry.ares.ico }, value: data },
          ]));
          select(data);
        }
      } catch (error) {
        if (!active) return;
        const code = (error as { data?: { error?: string } })?.data?.error;
        setNotice(dic && code === "ares-not-found" ? unknownDic : errorText(error));
      } finally {
        if (active) setLoading(null);
      }
    }
    setLoading(name ? "search" : "details");
    const timer = setTimeout(run, typeof input === "string" && !start ? 400 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
      abort?.();
    };
  }, [company, username, dispatch, input, start]);

  function change(value: string | RegistrySuggestion) {
    setInput(value);
    setStart(0);
    setResults(undefined);
    setNotice("");
    setLoading(typeof value === "string" ? null : "details");
  }

  function more() {
    if (!loading && results?.next != null) setStart(results.next);
  }

  return (
    <Autocomplete<RegistrySuggestion, false, false, true>
      freeSolo
      openOnFocus
      disableListWrap
      size="small"
      value={selected}
      inputValue={optionLabel(input)}
      disabled={!!selected && loading === "details"}
      options={options}
      filterOptions={(matches) => matches}
      forcePopupIcon={options.length > 0}
      clearText="Vymazat"
      openText="Zobrazit shody v ARES"
      closeText="Zavřít nabídku"
      getOptionKey={(item) => (typeof item === "string" ? item : item.ico)}
      getOptionLabel={optionLabel}
      onInputChange={(_, value, reason) => {
        if (reason !== "input" && reason !== "clear") return;
        change(value);
      }}
      onChange={(_, match) => {
        if (match && typeof match !== "string") change(match);
      }}
      onHighlightChange={(_, item, reason) => {
        if (reason === "keyboard" && item && item === options.at(-1)) more();
      }}
      slots={{ paper: Suggestions }}
      slotProps={{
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
          <small>IČO {match.ico} · {match.seat}</small>
        </li>
      )}
      renderInput={(params) => (
        <ValidationField
          {...params}
          autoFocus
          label="IČO, DIČ nebo název"
          helperText={loading ? status : notice}
          slotProps={{
            htmlInput: { ...params.inputProps, "aria-busy": !!loading },
            input: {
              ...params.InputProps,
              endAdornment: (
                <>
                  {loading && <CircularProgress size={18} aria-label={status} />}
                  {params.InputProps.endAdornment}
                </>
              ),
            },
          }}
        />
      )}
    />
  );
}
