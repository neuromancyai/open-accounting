import { memo, useEffect, useMemo, useState } from "react";
import { useOutletContext } from "react-router";
import { Alert, Button, IconButton, Paper, Radio, RadioGroup, TextField } from "@mui/material";
import Edit from "@mui/icons-material/EditOutlined";
import Done from "@mui/icons-material/Done";
import Add from "@mui/icons-material/Add";
import Remove from "@mui/icons-material/DeleteOutline";
import { useForm, useWatch, useFieldArray, type UseFormReturn, type Control } from "react-hook-form";
import type { InvoiceExample } from "@open-accounting/cloud";
import type { Context } from "./Workspace.js";
import { api, actions, useAppDispatch } from "./state.js";
import { InvoiceSheet, type InvoiceLayout } from "./InvoicePreview.js";
import { Files, TemplatePreview } from "./DocumentFiles.js";
import { LoaderButton } from "./LoaderButton.js";
import { errorText } from "./messages.js";
import { Studio, Miniature } from "./Appearance.styles.js";
import { exampleInvoice, examples, sampleData, type SampleData, type ExampleId } from "./invoiceExamples.js";
const builtin = (key: string): key is InvoiceLayout => key === "classic" || key === "modern";
const select = { select: { native: true }, inputLabel: { shrink: true } };
const Gallery = memo(function Gallery({ choice, choose }: { choice: string; choose: (id: string) => void }) {
  const {
    scope,
    workspace: { documents, files },
  } = useOutletContext<Context>();
  const [update, { isLoading, error, reset }] = api.useUpdateDocumentsMutation();
  const dispatch = useAppDispatch();
  const current = documents.templateId ?? documents.layout;
  const options = [
    { id: "classic", name: "Klasická" },
    { id: "modern", name: "Moderní" },
    ...files.filter((f) => f.source === null),
  ];
  function pick(id: string) {
    reset();
    choose(id);
  }
  async function save() {
    const settings = builtin(choice) ? { layout: choice } : { layout: documents.layout, templateId: choice };
    const { data } = await update({ scope, data: settings });
    if (!data) return;
    dispatch(api.util.upsertQueryEntries([{ endpointName: "workspace", arg: scope, value: data }]));
    dispatch(actions.notify("Výchozí šablona byla uložena."));
  }
  return (
    <Paper variant="outlined" className="gallery">
      <h2>Šablony faktur</h2>
      <RadioGroup
        className="options"
        aria-label="Šablony faktur"
        name="theme"
        value={choice}
        onChange={(_, key) => pick(key)}
      >
        {options.map(({ id, name }) => (
          <label key={id} className={"option" + (id === choice ? " chosen" : "")} data-theme={id}>
            <Miniature aria-hidden="true" className={builtin(id) ? id : "custom"}>
              {builtin(id) ? (
                <>
                  <i />
                  <b />
                </>
              ) : (
                "HBS"
              )}
            </Miniature>
            <span className="name">
              <strong title={name}>{name}</strong>
              <small className={id === current ? "default" : ""}>
                {id === current ? "Výchozí" : builtin(id) ? "Vestavěná" : "Vlastní"}
              </small>
            </span>
            <Radio value={id} size="small" disabled={isLoading} />
          </label>
        ))}
      </RadioGroup>
      <LoaderButton
        type="button"
        onClick={save}
        disabled={current === choice}
        loading={isLoading}
        data-action="save-theme"
      >
        {choice === current ? "Výchozí šablona" : "Nastavit jako výchozí"}
      </LoaderButton>
      {error && <Alert severity="error">{errorText(error)}</Alert>}
      <div className="upload">
        <Files source={null} selected={choice} onUploaded={pick} />
        <small>ZIP do 2 MB · index.hbs v kořeni, CSS a obrázky PNG, JPG nebo WebP</small>
      </div>
    </Paper>
  );
});

function ExampleEditor({ form }: { form: UseFormReturn<SampleData> }) {
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "items" });
  const bind = (key: Parameters<typeof form.register>[0]) => {
    const { ref, ...props } = form.register(key);
    return { ...props, inputRef: ref };
  };
  const shrink = { inputLabel: { shrink: true } };
  return (
    <div className="fields">
      <div className="form-grid">
        <TextField label="Dodavatel" {...bind("issuer")} slotProps={shrink} />
        <TextField label="Číslo faktury" {...bind("number")} slotProps={shrink} />
        <TextField label="Odběratel" {...bind("buyer")} slotProps={shrink} />
        <TextField label="Sídlo odběratele" {...bind("seat")} slotProps={shrink} />
        <TextField label="Bankovní účet" {...bind("bankAccount")} slotProps={shrink} />
        <TextField label="Variabilní symbol" {...bind("variableSymbol")} slotProps={shrink} />
      </div>
      <TextField select label="DPH" {...bind("rate")} slotProps={select} defaultValue={form.getValues("rate")}>
        <option value="21">21 %</option>
        <option value="12">12 %</option>
        <option value="none">Bez DPH</option>
      </TextField>
      <div className="items">
        {fields.map((field, i) => (
          <div className="item" key={field.id}>
            <TextField label="Položka" {...bind(`items.${i}.description`)} slotProps={shrink} />
            <TextField
              label="Množství"
              type="number"
              {...bind(`items.${i}.quantity`)}
              slotProps={{ ...shrink, htmlInput: { min: 1, step: 1 } }}
            />
            <TextField
              label="Cena za MJ v Kč"
              {...bind(`items.${i}.price`)}
              slotProps={{ ...shrink, htmlInput: { inputMode: "decimal" } }}
            />
            <IconButton
              aria-label={"Odebrat položku " + (i + 1)}
              size="small"
              disabled={fields.length === 1}
              onClick={() => remove(i)}
            >
              <Remove fontSize="small" />
            </IconButton>
          </div>
        ))}
      </div>
      <div className="field-actions">
        <Button
          size="small"
          startIcon={<Add />}
          onClick={() => append({ description: "Další služba", quantity: "1", price: "100" })}
          disabled={fields.length >= 100}
        >
          Přidat položku
        </Button>
        <small>Změny platí jen pro náhled</small>
      </div>
    </div>
  );
}
const SampleFrame = memo(TemplatePreview);
function CustomSample({ choice, example }: { choice: string; example: InvoiceExample }) {
  const [settled, set] = useState(example);
  useEffect(() => {
    if (example === settled) return;
    const timer = setTimeout(() => set(example), 400);
    return () => clearTimeout(timer);
  }, [example, settled]);
  return (
    <div aria-busy={example !== settled}>
      <SampleFrame key={choice} previewOnly id={choice} invoice={settled} />
    </div>
  );
}
function SamplePreview({ choice, control }: { choice: string; control: Control<SampleData> }) {
  const values = useWatch({ control });
  const result = useMemo(() => {
    try {
      return exampleInvoice(values as SampleData);
    } catch (e) {
      return { message: errorText(e) };
    }
  }, [values]);
  if ("message" in result) return <Alert severity="warning">{result.message}</Alert>;
  return builtin(choice) ? (
    <InvoiceSheet layout={choice} invoice={result.invoice} />
  ) : (
    <CustomSample choice={choice} example={result.example} />
  );
}

function Canvas({ choice }: { choice: string }) {
  const {
    workspace: { book },
  } = useOutletContext<Context>();
  const [preset, setPreset] = useState<ExampleId>("standard");
  const [savedId, setSavedId] = useState("");
  const [editing, edit] = useState(false);
  const form = useForm<SampleData>({ defaultValues: sampleData("standard") });
  const invoice = savedId ? book.invoices.find((i) => i.id === savedId) : undefined;
  const change = (key: string) => {
    if (Object.hasOwn(examples, key)) {
      const sample = key as ExampleId;
      setPreset(sample);
      form.reset(sampleData(sample));
      setSavedId("");
    } else {
      edit(false);
      setSavedId(key === "edited" ? "" : key);
    }
  };
  const dirty = form.formState.isDirty;
  return (
    <Paper variant="outlined" className="canvas">
      <div className="bar">
        <h2>Náhled</h2>
        <TextField
          name="previewSource"
          select
          label="Data náhledu"
          value={invoice?.id ?? (dirty ? "edited" : preset)}
          onChange={(e) => change(e.target.value)}
          slotProps={select}
        >
          {dirty && <option value="edited">Upravená ukázka</option>}
          <optgroup label="Ukázková data">
            {Object.entries(examples).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </optgroup>
          {!!book.invoices.length && (
            <optgroup label="Vydané faktury">
              {book.invoices.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.number} · {i.buyer.name}
                </option>
              ))}
            </optgroup>
          )}
        </TextField>
        {!invoice && (
          <Button
            size="small"
            variant={editing ? "contained" : "outlined"}
            aria-expanded={editing}
            data-action="edit-sample"
            startIcon={editing ? <Done /> : <Edit />}
            onClick={() => edit((v) => !v)}
          >
            {editing ? "Hotovo" : "Upravit data"}
          </Button>
        )}
      </div>
      {editing && !invoice && <ExampleEditor form={form} />}
      <div className={"paper" + (builtin(choice) ? "" : " uploaded")} data-preview-content>
        {invoice ? (
          builtin(choice) ? (
            <InvoiceSheet layout={choice} invoice={invoice} />
          ) : (
            <TemplatePreview id={choice} invoice={invoice.id} previewOnly />
          )
        ) : (
          <SamplePreview control={form.control} choice={choice} />
        )}
      </div>
    </Paper>
  );
}
export function Appearance() {
  const {
    workspace: { documents },
  } = useOutletContext<Context>();
  const [choice, choose] = useState<string>();
  const active = choice ?? documents.templateId ?? documents.layout;
  return (
    <Studio>
      <div className="columns">
        <Gallery choice={active} choose={choose} />
        <Canvas choice={active} />
      </div>
    </Studio>
  );
}
