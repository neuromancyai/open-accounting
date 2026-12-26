import { useEffect, useState } from "react";
import { Button, Alert, Paper, TextField } from "@mui/material";
import { styled } from "@mui/material/styles";
import { useOutletContext } from "react-router";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  NumberSeries,
  registers,
  suggestNumber,
  law,
  profile,
  type Book,
  type Register,
} from "@open-accounting/ontology";
import type { Context } from "./Workspace.js";

import { LoaderButton } from "./LoaderButton.js";
import { actions, api, useAppDispatch } from "./state.js";
import { pages } from "./paths.js";
import { theme, border } from "./theme.js";
import { errorText, validationText } from "./messages.js";

const Settings = styled("div")({
  overflowY: "auto",
  padding: "18px 30px 32px",
  fontSize: 14,
  "& .panel": { maxWidth: 960, padding: 26, borderRadius: 14 },
  "& h2": { margin: 0, fontSize: 18, fontWeight: 650 },
  "& p": { color: theme.palette.text.secondary, margin: "4px 0 0", fontSize: 13.5 },
  "& .series": {
    display: "grid",
    gap: 16,
    gridTemplateColumns: "1.4fr 1fr .85fr 1fr",
    alignItems: "center",
    padding: "16px 0",
    borderBottom: border,
  },
  "& .series:first-of-type": { marginTop: 8 },
  "& .series strong": { fontWeight: 600 },
  "& .series output": {
    fontWeight: 600,
    color: theme.palette.primary.main,
    overflowWrap: "anywhere",
    fontVariantNumeric: "tabular-nums",
  },
  "& .series small": { fontSize: 12, display: "block", fontWeight: 400, color: theme.palette.text.secondary },
  "& .MuiInputBase-root": { fontSize: 14 },
  "& .submit": {
    display: "flex",
    gap: 12,
    alignItems: "center",
    justifyContent: "flex-end",
    flexWrap: "wrap",
    paddingTop: 22,
  },

  "& .MuiAlert-root": { marginTop: 16 },
  "@container (max-width:900px)": { padding: 14, "& .panel": { padding: 18 }, "& .series": { gap: 10 } },
  "@container (max-width:760px)": {
    "& .series": { gridTemplateColumns: "1fr 1fr", rowGap: 14 },
    "& .series output": { gridRow: 1, gridColumn: 2, textAlign: "right" },
  },
});
function NextNumber({ series, book, register }: { series: NumberSeries; book: Book; register: Register }) {
  let next;
  try {
    next = suggestNumber.run(book, register, series);
  } catch (e) {
    next = errorText(e);
  }
  return (
    <output data-next={register}>
      <small>Další číslo</small>
      {next}
    </output>
  );
}
export function DocumentSettings() {
  const {
    scope,
    workspace: { documents, book },
  } = useOutletContext<Context>();
  const dispatch = useAppDispatch();
  const [update, { isLoading, error }] = api.useUpdateDocumentsMutation();
  const {
    control,
    register,
    reset,
    handleSubmit,
    formState: { isDirty, errors },
  } = useForm<NumberSeries>({ resolver: zodResolver(NumberSeries), mode: "onChange", defaultValues: documents.series });
  const values = useWatch({ control });
  const parsed = NumberSeries.safeParse(values);
  const [initial, setInitial] = useState(documents.series);
  useEffect(() => {
    if (isDirty || initial === documents.series) return;
    reset(documents.series);
    setInitial(documents.series);
  }, [documents.series, initial, isDirty, reset]);
  const save = handleSubmit(async (series) => {
    const { data } = await update({ scope, data: { series } });
    if (!data) return;
    dispatch(api.util.upsertQueryEntries([{ endpointName: "workspace", arg: scope, value: data }]));
    reset(data.documents.series);
    setInitial(data.documents.series);
    dispatch(actions.notify("Nastavení dokladů bylo uloženo."));
  });
  return (
    <Settings>
      <Paper variant="outlined" className="panel" component="form" onSubmit={save} noValidate>
        <h2>Číselné řady · {profile.from.slice(0, 4)}</h2>
        <p>Číslo tvoří předpona a pět číslic. Řada pokračuje od zadané hodnoty nebo za posledním použitým číslem.</p>
        {registers.map((key) => {
          const { ref: prefixRef, ...prefix } = register(`${key}.prefix`);
          const { ref: firstRef, ...first } = register(`${key}.first`, { valueAsNumber: true });
          return (
            <div key={key} className="series" role="group" aria-label={pages[key]}>
              <strong>{pages[key]}</strong>
              <TextField
                {...prefix}
                inputRef={prefixRef}
                disabled={isLoading}
                label="Předpona"
                error={!!errors[key]?.prefix}
                slotProps={{ htmlInput: { maxLength: 35 } }}
              />
              <TextField
                {...first}
                inputRef={firstRef}
                disabled={isLoading}
                label="Začít od"
                type="number"
                error={!!errors[key]?.first}
                slotProps={{ htmlInput: { min: 1, max: 99999 } }}
              />
              {parsed.success ? <NextNumber book={book} register={key} series={parsed.data} /> : <output>—</output>}
            </div>
          );
        })}
        {!parsed.success && (
          <Alert severity="error">
            {validationText(
              parsed.error.issues[0].message === "duplicate-series" ? "duplicate-series" : "invalid-series",
            )}
          </Alert>
        )}
        <p>Předpona může obsahovat písmena A–Z, číslice, pomlčku, podtržítko a lomítko. Začít můžete od 1 do 99 999.</p>
        <p>
          Uložené doklady zůstanou beze změny.{" "}
          <a href={law.document.section} target="_blank" rel="noopener">
            § 11 ZÚ
          </a>{" "}
          ·{" "}
          <a href={law.details.section} target="_blank" rel="noopener">
            § 29 ZDPH
          </a>
        </p>
        {error && <Alert severity="error">{errorText(error)}</Alert>}
        <div className="submit">
          <Button
            disabled={!isDirty || isLoading}
            onClick={() => {
              reset(documents.series);
              setInitial(documents.series);
            }}
          >
            Zrušit změny
          </Button>
          <LoaderButton loading={isLoading} disabled={!isDirty || !parsed.success} data-action="save-documents">
            Uložit změny
          </LoaderButton>
        </div>
      </Paper>
    </Settings>
  );
}
