import { useMemo, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useController, useForm, type RegisterOptions } from "react-hook-form";
import { z } from "zod";
import { Alert, Button, Chip, DialogActions, DialogContent, DialogTitle, TableCell, Tooltip } from "@mui/material";
import { styled } from "@mui/material/styles";
import Add from "@mui/icons-material/Add";
import Warning from "@mui/icons-material/WarningAmberRounded";
import { useOutletContext } from "react-router";
import {
  NumberRule, NumberSeries, documentTypeToken, numberedKinds, previewSeries, profile, suggestedReset,
  type Book, type NumberedKind,
} from "@open-accounting/ontology";
import { kinds } from "./documentForm.js";
import { documentIcons } from "./documentIcons.js";
import { DocumentTypeChip, DocumentTypeMultiSelect } from "./DocumentType.js";
import { Content, PageHeading, PageTitle } from "./layout.js";
import { LoaderButton } from "./LoaderButton.js";
import { errorText, validationText } from "./messages.js";
import { RegisterRow, RegisterTable } from "./RegisterTable.js";
import { SeriesTemplateField } from "./SeriesTemplateField.js";
import { DefaultCheckbox, DeleteCell, SettingsDialog, SettingsPanel } from "./SettingsRegister.js";
import { actions, api, useAppDispatch } from "./state.js";
import { theme } from "./theme.js";
import { ValidationField } from "./ValidationField.js";
import type { Context } from "./Workspace.js";

const resets = { never: "Nikdy", yearly: "Ročně", monthly: "Měsíčně" };
const resetLabels = { never: "Bez obnovení", yearly: "Obnovuje se ročně", monthly: "Obnovuje se měsíčně" };
const directions = { issued: "Vydané", received: "Přijaté" };
const columns = [
  ["name", "Řada", "23%"],
  ["kinds", "Typy dokladů", "auto"],
  ["template", "Šablona", "17%"],
  ["next", "Další číslo", "14%"],
] as const;
const select = { select: { native: true }, inputLabel: { shrink: true } };

type PreviewProps = { book: Book; rule: NumberRule; date: string; detail?: boolean };

function Preview({ book, rule, date, detail }: PreviewProps) {
  const valid = detail ? NumberRule.safeParse({ ...rule, name: rule.name.trim() || "Náhled" }).data : rule;
  const number = (kind?: NumberedKind) => valid
    ? <NumberPreview rule={valid} book={book} date={date} detail={detail} kind={kind} />
    : <span>—</span>;
  if (!rule.template.includes(documentTypeToken) || !rule.kinds.length) return number();
  return (
    <div className="type-previews">
      {rule.kinds.map((kind) => {
        const Icon = documentIcons[kind];
        return (
          <div key={kind}>
            <Tooltip title={kinds[kind]} arrow><Icon aria-label={kinds[kind]} /></Tooltip>
            {number(kind)}
          </div>
        );
      })}
    </div>
  );
}

function NumberPreview({ book, rule, date, detail, kind }: PreviewProps & { kind?: NumberedKind }) {
  const result = useMemo(() => {
    try {
      return previewSeries(book, rule, date, kind);
    } catch (error) {
      return { error: errorText(error) };
    }
  }, [book, rule, date, kind]);
  if ("error" in result || result.occupied) {
    const warning = "error" in result ? result.error : result.occupied + " · Obsazeno";
    if (detail) return <output data-next={rule.id} className="warning">{warning}</output>;
    return (
      <Tooltip title={warning} arrow>
        <output data-next={rule.id} className="warning">
          <Warning sx={{ fontSize: 16 }} />
          <span className="truncate">{"error" in result ? result.error : result.occupied}</span>
        </output>
      </Tooltip>
    );
  }
  const text = detail ? result.upcoming.join("  ·  ") : result.number;
  return <output data-next={rule.id} title={text}>{text}</output>;
}

function SeriesType({ kind }: { kind: NumberedKind }) {
  const Icon = documentIcons[kind];
  const [open, setOpen] = useState(false);
  return (
    <>
      <DocumentTypeChip className="type-label" kind={kind} />
      <Tooltip title={kinds[kind]} arrow open={open} disableTouchListener
        onOpen={() => setOpen(true)} onClose={() => setOpen(false)}>
        <Chip className="type-icon" component="button" type="button" icon={<Icon />}
          onClick={() => setOpen(true)} onBlur={() => setOpen(false)} />
      </Tooltip>
    </>
  );
}

type DialogState = { original?: NumberRule; deleting?: boolean };

export function DocumentSettings() {
  const { today, workspace: { documents: { series }, book } } = useOutletContext<Context>();
  const [dialog, open] = useState<DialogState>();
  const date = today < profile.from ? profile.from : today > profile.through ? profile.through : today;
  return (
    <Content>
      <PageHeading>
        <PageTitle>Číselné řady</PageTitle>
        <Button variant="contained" startIcon={<Add />} onClick={() => open({})}>Přidat řadu</Button>
      </PageHeading>
      <SeriesPanel variant="outlined">
        <RegisterTable label="Číselné řady" columns={columns} minWidth={0} actionWidth={52}
          empty={series.length ? undefined : "Žádné číselné řady"}>
          {series.map((rule) => (
            <RegisterRow key={rule.id} onOpen={() => open({ original: rule })} aria-label={"Upravit řadu " + rule.name}>
              <TableCell>
                <strong className="truncate" title={rule.name}>{rule.name}</strong>
                <small>{directions[rule.direction]}</small>
              </TableCell>
              <TableCell className="document-types">
                <div className={rule.direction}>
                  {rule.kinds.map((kind) => <SeriesType key={kind} kind={kind} />)}
                </div>
              </TableCell>
              <TableCell className="template">
                <code className="truncate" title={rule.template}>{rule.template}</code>
                <small>{resetLabels[rule.reset]}</small>
              </TableCell>
              <TableCell>
                <Preview rule={rule} date={date} book={book} />
                <small className="truncate compact-template">{rule.template}</small>
              </TableCell>
              <DeleteCell title="Odstranit řadu" item={rule.name} onClick={() => open({ original: rule, deleting: true })} />
            </RegisterRow>
          ))}
        </RegisterTable>
      </SeriesPanel>
      {dialog && <SeriesDialog {...dialog} date={date} close={() => open(undefined)} />}
    </Content>
  );
}

function SeriesDialog({ original, deleting, date, close }: DialogState & { date: string; close: () => void }) {
  const { scope, workspace: { documents, book } } = useOutletContext<Context>();
  const [series] = useState(documents.series);
  const [initial] = useState<NumberRule>(() => original ?? {
    id: crypto.randomUUID(), direction: "issued", kinds: ["invoice"], name: "", template: "", first: 1, reset: "never",
  });
  const [automatic, setAutomatic] = useState(!original || suggestedReset(original.template) === original.reset);
  const [priority, setPriority] = useState<boolean>();
  const [update, { isLoading, error }] = api.useUpdateDocumentsMutation();
  const dispatch = useAppDispatch();
  const others = series.filter((r) => r.id !== initial.id);
  function proposal({ counterScope, ...fields }: NumberRule) {
    const rule: NumberRule = fields.template.includes(documentTypeToken)
      ? { ...fields, counterScope: counterScope ?? "perType" }
      : fields;
    const shared = others.some((r) => r.direction === rule.direction && r.kinds.some((k) => rule.kinds.includes(k)));
    const list = original ? series.map((r) => r.id === rule.id ? rule : r) : [...others, rule];
    const proposed = !shared || priority === undefined ? list : priority ? [rule, ...others] : [...others, rule];
    return { rule, shared, proposed };
  }
  const { control, register, watch, handleSubmit, setValue, formState: { errors, isSubmitted, touchedFields } } =
    useForm<NumberRule, unknown, NumberSeries>({
      defaultValues: initial,
      mode: "onTouched",
      resolver: zodResolver(z.transform((input: NumberRule, ctx) => {
        // A non-integer aborts Zod's cross-field checks. Zero fails the minimum without hiding other errors.
        const rule = Number.isSafeInteger(input.first) ? input : { ...input, first: 0 };
        const result = NumberSeries.safeParse(proposal(rule).proposed);
        if (result.success) return result.data;
        for (const { message, path } of result.error.issues) {
          // A collision can be reported on the other series, depending on default order.
          const field = message === "duplicate-series" ? "template" : path[1] ?? "root";
          ctx.addIssue({ code: "custom", path: [field], message });
        }
        return z.NEVER;
      })),
    });
  function field(name: keyof NumberRule, options?: RegisterOptions<NumberRule>) {
    const { ref, ...props } = register(name, options);
    return { ...props, inputRef: ref, issue: errors[name]?.message };
  }
  // A dependent field starts showing errors only after its own first blur or a submit.
  function dependencies(...names: (keyof NumberRule)[]) {
    return names.filter((key) => isSubmitted || touchedFields[key]);
  }
  // Register in visual order so React Hook Form focuses the first invalid input.
  const name = field("name");
  const direction = field("direction");
  const { field: types } = useController({ control, name: "kinds", rules: { deps: dependencies("template") } });
  const { field: template } = useController({
    control, name: "template", rules: { deps: dependencies("first", "reset") },
  });
  const first = field("first", { valueAsNumber: true });
  const reset = field("reset", { onChange: () => setAutomatic(false) });
  const counterScope = field("counterScope");
  const { rule, shared, proposed } = proposal(watch());
  const firstInList = rule.kinds.length > 0 && rule.kinds.every((k) =>
    proposed.find((r) => r.direction === rule.direction && r.kinds.includes(k))?.id === rule.id);
  async function save(validated: NumberSeries) {
    if (isLoading) return;
    const previous = series.map(({ id, version = 1 }) => ({ id, version }));
    const { data } = await update({ scope, data: { series: validated, previous } });
    if (!data) return;
    dispatch(api.util.upsertQueryEntries([{ endpointName: "workspace", arg: scope, value: data }]));
    dispatch(actions.notify(deleting ? "Číselná řada byla odstraněna." : "Číselná řada byla uložena."));
    close();
  }
  return (
    <RuleDialog open maxWidth="sm" onClose={isLoading ? undefined : close} aria-labelledby="series-title">
      <DialogTitle id="series-title">
        {deleting ? "Odstranit číselnou řadu?" : original ? "Upravit číselnou řadu" : "Nová číselná řada"}
      </DialogTitle>
      <DialogContent>
        <form id="series-form" noValidate onSubmit={deleting ? (e) => {
          e.preventDefault();
          void save(others);
        } : handleSubmit(save)}>
          {deleting ? (
            <div>Odstraníte řadu „{original?.name}“. Čísla uložených dokladů zůstanou beze změny.</div>
          ) : (
            <>
              <ValidationField {...name} label="Název řady" required autoFocus={!original}
                slotProps={{ htmlInput: { maxLength: 80 } }} />
              <ValidationField {...direction} select label="Směr" slotProps={select}>
                {Object.entries(directions).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </ValidationField>
              <DocumentTypeMultiSelect options={numberedKinds} value={types.value} onChange={types.onChange}
                inputRef={types.ref} onBlur={types.onBlur} issue={errors.kinds?.message} />
              <SeriesTemplateField
                name={template.name} inputRef={template.ref} value={template.value} onBlur={template.onBlur}
                issue={errors.template?.message}
                onChange={(value) => {
                  if (automatic) setValue("reset", suggestedReset(value));
                  template.onChange(value);
                }}
              />
              <ValidationField {...first} label="Začít od" type="number" slotProps={{ htmlInput: { min: 1 } }} />
              <ValidationField {...reset} select label="Obnovení číslování" slotProps={select}>
                {Object.entries(resets).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </ValidationField>
              {rule.template.includes(documentTypeToken) && (
                <ValidationField {...counterScope} select label="Číslování" slotProps={select}>
                  <option value="perType">Samostatně pro každý typ</option>
                  <option value="shared">Společně pro všechny typy</option>
                </ValidationField>
              )}
              <div className="preview">
                <small>Další čísla k {date.split("-").reverse().join(". ")}</small>
                <Preview book={book} rule={rule} date={date} detail />
              </div>
              <DefaultCheckbox label="Výchozí řada" disabled={!shared} checked={firstInList} onChange={setPriority} />
            </>
          )}
          {errors.root && <Alert severity="error">{validationText(errors.root.message)}</Alert>}
          {error && <Alert severity="error">{errorText(error)}</Alert>}
        </form>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={isLoading}>Zrušit</Button>
        <LoaderButton form="series-form" data-action="save-documents" loading={isLoading}
          color={deleting ? "error" : "primary"}
          disabled={!deleting && !!original && JSON.stringify(proposed) === JSON.stringify(series)}>
          {deleting ? "Odstranit" : original ? "Uložit změny" : "Přidat"}
        </LoaderButton>
      </DialogActions>
    </RuleDialog>
  );
}

const typePreviews = {
  display: "grid",
  gap: 4,
  minWidth: 0,
  "& > div": { display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", alignItems: "center", gap: 6 },
  "& > div > svg": { fontSize: 17, color: theme.palette.text.secondary },
};

const SeriesPanel = styled(SettingsPanel)({
  "& small.compact-template": { display: "none", fontFamily: "monospace" },
  "& .document-types > div": { display: "flex", flexWrap: "wrap", gap: "5px 6px" },
  "& .received .MuiChip-root": { backgroundColor: "#e5f6ef", color: "#12674f" },
  "& .MuiChip-root .MuiChip-icon": { fontSize: 15, marginLeft: 7, marginRight: -3, color: "inherit" },
  "& .type-icon": { display: "none" },
  "& output": { display: "block", overflow: "hidden", textOverflow: "ellipsis" },
  "& .type-previews": { ...typePreviews, fontSize: 12, fontVariantNumeric: "tabular-nums" },
  "& output.warning": { display: "flex", alignItems: "center", gap: 5, color: theme.palette.warning.dark },
  "@container (min-width: 770px) and (max-width: 829px)": {
    "& thead th:nth-child(2), & tbody td.document-types": { paddingInline: 4 },
    "& .MuiChip-root": { fontSize: 11.5 },
    "& .MuiChip-label": { paddingInline: 5 },
    "& .MuiChip-root .MuiChip-icon": { marginLeft: 5, marginRight: -2 },
  },
  "@container (max-width: 769px)": {
    "& .type-label, & .type-icon .MuiChip-label": { display: "none" },
    "& .type-icon": { display: "inline-flex", width: 32, height: 32, cursor: "help" },
    "& .type-icon .MuiChip-icon": { margin: 0, fontSize: 20 },
    "& .type-icon:focus-visible": { outline: "2px solid currentColor", outlineOffset: 2 },
    "& colgroup": { display: "none" },
    "& th:first-child": { width: 184 },
    "& th:nth-child(3)": { width: 140 },
    "& th:nth-child(4)": { width: 112 },
    "& th:last-child": { width: 52 },
    "& thead th:nth-child(2), & tbody td.document-types": { paddingInline: 6 },
  },
  "@container (max-width: 649px)": {
    "& th:first-child": { width: "auto" },
    "& th:nth-child(2)": { width: 96 },
    "& th:nth-child(3)": { width: 136 },
    "& th:nth-child(4)": { width: 106 },
    "& th:last-child": { width: 46 },
    "& thead th:not(.row-actions), & tbody td:not(.empty)": { paddingInline: 6 },
    "& thead th:first-child, & tbody td:first-child": { paddingLeft: 12 },
    "& tbody td.document-types": { paddingBlock: 2 },
    "& .document-types > div": { gap: 4 },
    "& .type-icon": { width: 30, height: 30 },
    "& .type-icon .MuiChip-icon": { fontSize: 19 },
    "& strong.truncate": { whiteSpace: "normal", overflowWrap: "anywhere" },
  },
  "@container (max-width: 549px)": {
    "& th:nth-child(3), & td.template": { display: "none" },
    "& small.compact-template": { display: "block" },
  },
  "@container (max-width: 399px)": {
    "& thead th:not(.row-actions), & tbody td:not(.empty)": { paddingInline: 4 },
    "& thead th:first-child, & tbody td:first-child": { paddingLeft: 10 },
    "& th:nth-child(2)": { width: 76, whiteSpace: "normal" },
    "& th:nth-child(4)": { width: 94 },
    "& th:last-child": { width: 40 },
  },
});

const RuleDialog = styled(SettingsDialog)({
  "& .preview": {
    marginBottom: 6, padding: "12px 16px", display: "grid", gap: 3, backgroundColor: "#f5f5ff", borderRadius: 9,
    color: theme.palette.primary.main, fontWeight: 600, fontVariantNumeric: "tabular-nums",
    "& small": { fontWeight: 400 },
    "& .type-previews": { ...typePreviews, marginTop: 4 },
    "& output": { whiteSpace: "nowrap", overflowX: "auto", scrollbarWidth: "none" },
  },
  "& .warning": { color: theme.palette.warning.dark },
});
