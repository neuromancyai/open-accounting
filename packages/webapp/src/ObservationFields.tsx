import { memo, useId, type Ref } from "react";
import { Button, IconButton, MenuItem, TextField } from "@mui/material";
import Add from "@mui/icons-material/AddRounded";
import MoreFields from "@mui/icons-material/TuneRounded";
import Items from "@mui/icons-material/FormatListBulletedRounded";
import Delete from "@mui/icons-material/DeleteOutlineRounded";
import { styled } from "@mui/material/styles";
import {
  useFormState,
  type Control,
  type ControllerRenderProps,
  type UseFormRegister,
  type UseFieldArrayReturn,
} from "react-hook-form";
import { EvidenceKind, observationLineLimit, type Observation } from "@open-accounting/ontology";
import { labels } from "./EvidenceView.js";
import { documentIcons } from "./EvidenceRecognition.js";
import { EvidenceSection, type SectionHandle } from "./EvidenceSection.js";
import { validationText } from "./messages.js";
import { border, theme } from "./theme.js";

type Header = Exclude<keyof Observation, "lines" | "kind">;
type Line = NonNullable<Observation["lines"]>[number];

export const fieldLabels = {
  number: "Číslo dokumentu",
  date: "Datum z dokumentu",
  dueOn: "Splatnost",
  amount: "Celkem",
  currency: "Měna",
  sellerName: "Dodavatel",
  buyerName: "Odběratel",
  seller: "IČO dodavatele",
  buyer: "IČO odběratele",
  sellerVatId: "DIČ dodavatele",
  buyerVatId: "DIČ odběratele",
  orderReference: "Číslo objednávky odběratele",
  customerCode: "Kód zákazníka",
  paymentTerms: "Platební podmínky",
  deliveryTerms: "Dodací podmínky",
  shippingMethod: "Způsob dopravy",
  shippingAddress: "Dodací adresa",
  weight: "Hmotnost",
  subtotal: "Mezisoučet",
  freight: "Doprava",
  tax: "Daň",
  taxableOn: "Datum zdanitelného plnění",
  variableSymbol: "Variabilní symbol",
  bankAccount: "Číslo účtu / IBAN",
  issuer: "IČO vystavitele",
  recipient: "IČO příjemce",
  issuerVatId: "DIČ vystavitele",
  recipientVatId: "DIČ příjemce",
  note: "Poznámka",
} satisfies Record<Header, string>;

export const lineLabels = {
  description: "Popis",
  productCode: "Kód",
  quantity: "Množství",
  unit: "MJ",
  unitNet: "Cena za MJ",
  rate: "DPH (%)",
  amount: "Celkem",
} satisfies Record<keyof Line, string>;
const fields = Object.keys(fieldLabels) as Header[];
const cells = Object.keys(lineLabels) as (keyof Line)[];
const basic = new Set<Header>([
  "number",
  "date",
  "dueOn",
  "amount",
  "currency",
  "sellerName",
  "buyerName",
  "seller",
  "buyer",
  "sellerVatId",
  "buyerVatId",
]);
const paymentFields = ["variableSymbol", "bankAccount"] as const;
const extra = fields.filter((key) => !basic.has(key) && key !== "note" && !paymentFields.some((p) => p === key));
const blank = Object.fromEntries(fields.map((key) => [key, ""]));
const blankLine: Line = { description: "", ...Object.fromEntries(cells.map((key) => [key, ""])) };

export function formDefaults(data: Observation): Observation {
  return { ...blank, ...data, lines: (data.lines ?? []).map((line) => ({ ...blankLine, ...line })) };
}

const TypeLabel = styled("span")({
  display: "flex",
  alignItems: "center",
  gap: 10,
  minWidth: 0,
  fontSize: 14,
  "& svg": { color: "#757575", fontSize: 19 },
  "& span": { overflow: "hidden", textOverflow: "ellipsis" },
  ".Mui-disabled & svg": { color: "inherit" },
});

const typeOptions = EvidenceKind.options.map((kind) => {
  const Icon = documentIcons[kind];
  return (
    <MenuItem key={kind} value={kind}>
      <TypeLabel>
        <Icon />
        <span>{labels[kind]}</span>
      </TypeLabel>
    </MenuItem>
  );
});

type TypeProps = {
  field: ControllerRenderProps<Observation, "kind">;
  disabled: boolean;
  error?: string;
};

export const DocumentTypeField = memo(function DocumentTypeField({
  field: { ref, ...input },
  disabled,
  error,
}: TypeProps) {
  return (
    <TextField
      select
      fullWidth
      {...input}
      inputRef={ref}
      label="Typ dokumentu"
      disabled={disabled}
      error={!!error}
      helperText={error}
    >
      {typeOptions}
    </TextField>
  );
});

type Fields = { control: Control<Observation>; register: UseFormRegister<Observation>; sectionRef: Ref<SectionHandle> };

export const ObservationFields = memo(function ObservationFields({
  data,
  kind,
  control,
  register,
  sectionRef,
}: Fields & { data: Observation; kind: EvidenceKind }) {
  const { errors } = useFormState({ control, name: fields, exact: true });
  const showPayment = kind === "invoice" || kind === "advance" || kind === "final";
  function field(key: Header) {
    const { ref, ...input } = register(key);
    const multiline = key === "note" || key === "shippingAddress";
    const wide = multiline || key === "number" || key === "shippingMethod";
    return (
      <TextField
        key={key}
        {...input}
        inputRef={ref}
        defaultValue={data[key] ?? ""}
        label={fieldLabels[key]}
        className={wide ? "wide" : undefined}
        multiline={multiline}
        maxRows={multiline ? 5 : undefined}
        error={!!errors[key]}
        helperText={validationText(errors[key]?.message)}
      />
    );
  }
  return (
    <>
      <div className="grid">
        {fields.filter((key) => basic.has(key)).map(field)}
        {showPayment && paymentFields.map(field)}
      </div>
      {field("note")}
      <EvidenceSection ref={sectionRef} title="Další údaje" icon={<MoreFields />}>
        <div className="grid">
          {!showPayment && paymentFields.map(field)}
          {extra.map(field)}
        </div>
      </EvidenceSection>
    </>
  );
});

type LineProps = Fields &
  Pick<UseFieldArrayReturn<Observation, "lines">, "fields" | "append" | "remove"> & {
    locked: boolean;
  };

type RowProps = Omit<LineProps, "fields" | "append" | "sectionRef"> & { index: number };
const ObservationRow = memo(function ObservationRow({ index, control, register, remove, locked }: RowProps) {
  const id = useId();
  const { errors } = useFormState({ control, name: `lines.${index}` });
  const issues = errors.lines?.[index];
  return (
    <tr>
      {cells.map((key) => {
        const message = validationText(issues?.[key]?.message);
        const errorId = id + "-" + key;
        return (
          <td key={key} data-label={lineLabels[key]}>
            <input
              {...register(`lines.${index}.${key}`)}
              aria-label={lineLabels[key] + " · položka " + (index + 1)}
              aria-required={key === "description" || undefined}
              aria-invalid={!!message}
              aria-describedby={message ? errorId : undefined}
              placeholder={key === "description" ? "Popis položky" : undefined}
            />
            {message && (
              <span role="alert" id={errorId}>
                {message}
              </span>
            )}
          </td>
        );
      })}
      {!locked && (
        <td className="action">
          <IconButton
            type="button"
            size="small"
            aria-label={"Odstranit položku " + (index + 1)}
            title="Odstranit položku"
            onClick={() => remove(index)}
          >
            <Delete fontSize="small" />
          </IconButton>
        </td>
      )}
    </tr>
  );
});

export const ObservationLines = memo(function ObservationLines({
  control,
  sectionRef,
  fields,
  append,
  remove,
  register,
  locked,
}: LineProps) {
  if (locked && !fields.length) return null;
  const full = fields.length >= observationLineLimit;
  return (
    <EvidenceSection ref={sectionRef} title="Položky" count={fields.length} icon={<Items />}>
      <Lines>
        {fields.length > 0 && (
          <div className="items">
            <table>
              <thead>
                <tr>
                  {cells.map((key) => (
                    <th key={key} scope="col">
                      {lineLabels[key]}
                      {key === "description" && !locked ? " *" : ""}
                    </th>
                  ))}
                  {!locked && <th className="action" aria-label="Akce" />}
                </tr>
              </thead>
              <tbody>
                {fields.map((line, i) => (
                  <ObservationRow
                    key={line.id}
                    index={i}
                    control={control}
                    register={register}
                    remove={remove}
                    locked={locked}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!locked && (
          <div className="inline add-line">
            {full && <small>Nejvýše {observationLineLimit} položek na podklad</small>}
            <Button
              type="button"
              size="small"
              variant="outlined"
              startIcon={<Add />}
              disabled={full}
              onClick={() => append(blankLine, { focusName: `lines.${fields.length}.description` })}
            >
              Přidat položku
            </Button>
          </div>
        )}
      </Lines>
    </EvidenceSection>
  );
});

const Lines = styled("div")({
  minWidth: 0,
  "& .add-line": { justifyContent: "flex-end" },
  "& .items + .add-line": { marginTop: 12 },
  "@media(max-width:480px)": {
    "& .add-line .MuiButton-root": { width: "100%" },
  },
  "& .items": {
    overflow: "auto",
    isolation: "isolate",
    boxSizing: "border-box",
    "& *": { boxSizing: "border-box" },
    maxHeight: 395,
    scrollPaddingTop: 40,
    scrollbarWidth: "thin",
  },
  "& table": { width: "100%", tableLayout: "fixed", borderSpacing: 0, fontSize: 13 },
  "& .action": { width: 38, textAlign: "center" },
  "& .action button": {
    color: theme.palette.text.secondary,
    "&:hover": { color: theme.palette.error.main, background: "#fff1f1" },
  },
  "& th": {
    textAlign: "left",
    padding: "8px 6px",
    color: theme.palette.text.secondary,
    background: "#f6f7fb",
    position: "sticky",
    top: 0,
    zIndex: 1,
    fontSize: 12,
  },
  "& th:first-of-type": { width: "27%" },
  "& th:nth-of-type(4)": { width: "7%" },
  "& td": { borderBottom: border, padding: "3px 2px", verticalAlign: "top" },
  "& td.action": { paddingTop: 6 },
  "& [role=alert]": { display: "block", fontSize: 12, margin: "4px 2px 3px", color: theme.palette.error.main },
  "& input": {
    width: "100%",
    padding: "8px 6px",
    borderRadius: 5,
    border: "1px solid #e8ebf3",
    color: "inherit",
    font: "inherit",
    textOverflow: "ellipsis",
    background: "transparent",
    "&:disabled": { borderColor: "transparent" },
    "&:enabled:hover": { borderColor: "#a6acc5" },
    "&:focus": { outline: "2px solid " + theme.palette.primary.main, outlineOffset: -2 },
    '&[aria-invalid="true"], &[aria-invalid="true"]:hover': {
      outlineColor: theme.palette.error.main,
      borderColor: theme.palette.error.main,
      scrollMarginBottom: 28,
    },
  },
  "@media(max-width:740px)": {
    "& .items": { maxHeight: "55dvh", scrollPaddingTop: 8 },
    "& table, & tbody": { display: "block" },
    "& thead": { display: "none" },
    "& tr": {
      display: "grid",
      position: "relative",
      gridTemplateColumns: "repeat(3, minmax(0,1fr))",
      gap: 8,
      background: "#f7f8fc",
      borderRadius: 10,
      padding: 12,
      "& + tr": { marginTop: 8 },
    },
    "& td": { padding: 0, border: 0 },
    "& td[data-label]::before": {
      content: "attr(data-label)",
      display: "block",
      color: theme.palette.text.secondary,
      fontSize: 12,
      marginBottom: 3,
    },
    "& td:first-of-type": { gridColumn: "1/-1", paddingRight: 34 },
    "& td.action": { position: "absolute", right: 7, top: 31, paddingTop: 0 },
    "& input": { background: "#fff", border: border },
  },
});
