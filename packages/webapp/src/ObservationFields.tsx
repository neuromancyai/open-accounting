import { memo, type KeyboardEvent, type Ref } from "react";
import { Button, IconButton } from "@mui/material";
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
import type { ZodType } from "zod";
import { type EvidenceKind, observationLineLimit, Observation } from "@open-accounting/ontology";
import { ObservationInput } from "./ObservationInput.js";
import { EvidenceSection, type SectionHandle } from "./EvidenceSection.js";
import { RecognitionWarning, type FieldReview } from "./RecognitionWarning.js";
import { validationText } from "./messages.js";
import { DetailTable, TableInput } from "./DetailTable.js";

type Header = Exclude<keyof Observation, "lines" | "kind">;
type Line = NonNullable<Observation["lines"]>[number];
const lineFields = Observation.shape.lines.unwrap().element.shape;

// A form-wide resolver would validate every remaining row on each field-array change.
export function observationRules(schema: ZodType<string | undefined>) {
  return { validate: (value: string | undefined) => schema.safeParse(value).error?.issues[0]?.message };
}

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
  constantSymbol: "Konstantní symbol",
  specificSymbol: "Specifický symbol",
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

const warningBorder = "#cf8b20";
function reviewEvents(review: FieldReview, name: string, label: string) {
  const open = () => review.open(name, label);
  return {
    onClick: open,
    onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      open();
    },
  };
}

function reviewSlots(review: FieldReview | undefined, name: string, label: string) {
  if (!review) return;
  // Keep the label clear of text inserted by a suggestion via RHF.setValue.
  const inputLabel = { shrink: true };
  if (!review.warnings.has(name)) return { inputLabel };
  return {
    inputLabel,
    root: reviewEvents(review, name, label),
    select: { readOnly: true },
    input: {
      readOnly: true,
      endAdornment: <RecognitionWarning name={name} label={label} review={review} />,
      sx: {
        paddingRight: "4px",
        "&, & input, & textarea, & .MuiSelect-select": { cursor: "pointer" },
        "& .MuiSelect-icon": { display: "none" },
        "&:not(.Mui-error) .MuiOutlinedInput-notchedOutline": { borderColor: warningBorder },
      },
    },
  };
}

type TypeProps = {
  field: ControllerRenderProps<Observation, "kind">;
  disabled: boolean;
  error?: string;
  review?: FieldReview;
};

export const DocumentTypeField = memo(function DocumentTypeField({
  field: { ref, ...input },
  disabled,
  error,
  review,
}: TypeProps) {
  return (
    <ObservationInput
      field="kind"
      fullWidth
      {...input}
      inputRef={ref}
      label="Typ dokumentu"
      slotProps={reviewSlots(review, "kind", "Typ dokumentu")}
      disabled={disabled}
      error={!!error}
      helperText={error}
    />
  );
});

type Fields = {
  control: Control<Observation>;
  register: UseFormRegister<Observation>;
  sectionRef: Ref<SectionHandle>;
  review?: FieldReview;
};

export const ObservationFields = memo(function ObservationFields({
  data,
  kind,
  control,
  register,
  sectionRef,
  review,
}: Fields & { data: Observation; kind: EvidenceKind }) {
  const { errors } = useFormState({ control, name: fields, exact: true });
  const showPayment = kind === "invoice" || kind === "advance" || kind === "final";
  const extraFields = showPayment ? extra : [...paymentFields, ...extra];
  const warnings = review && extraFields.filter((name) => review.warnings.has(name)).length;
  function field(key: Header) {
    const { ref, ...input } = register(key, observationRules(Observation.shape[key]));
    const wide = key === "note" || key === "shippingAddress" || key === "number" || key === "shippingMethod";
    return (
      <ObservationInput
        field={key}
        key={key}
        {...input}
        inputRef={ref}
        defaultValue={data[key] ?? ""}
        label={fieldLabels[key]}
        slotProps={reviewSlots(review, key, fieldLabels[key])}
        className={wide ? "wide" : undefined}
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
      <EvidenceSection ref={sectionRef} title="Další údaje" warnings={warnings} icon={<MoreFields />}>
        <div className="grid">{extraFields.map(field)}</div>
      </EvidenceSection>
    </>
  );
});

type LineProps = Fields &
  Pick<UseFieldArrayReturn<Observation, "lines">, "fields" | "append" | "remove"> & {
    locked: boolean;
  };

type RowProps = Omit<LineProps, "fields" | "append" | "sectionRef"> & { index: number };
const ObservationRow = memo(function ObservationRow({ index, control, register, remove, locked, review }: RowProps) {
  const { errors } = useFormState({ control, name: `lines.${index}` });
  const issues = errors.lines?.[index];
  return (
    <tr>
      {cells.map((key) => {
        const name = `lines.${index}.${key}` as const;
        const label = lineLabels[key] + " · položka " + (index + 1);
        const warning = review?.warnings.has(name) ? review : undefined;
        const message = warning ? undefined : validationText(issues?.[key]?.message);
        return (
          <td key={key} data-label={lineLabels[key]}>
            <TableInput
              {...register(name, observationRules(lineFields[key]))}
              readOnly={!!warning}
              {...(warning && reviewEvents(warning, name, label))}
              aria-label={label}
              aria-required={key === "description" || undefined}
              message={message}
              placeholder={key === "description" ? "Popis položky" : undefined}
            >
              {warning && <RecognitionWarning name={name} label={label} review={warning} />}
            </TableInput>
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
  review,
}: LineProps) {
  if (locked && !fields.length) return null;
  const full = fields.length >= observationLineLimit;
  const warnings = review && [...review.warnings.keys()].filter((name) => name.startsWith("lines.")).length;
  return (
    <Lines
      sectionRef={sectionRef}
      title="Položky"
      icon={<Items />}
      count={fields.length}
      warnings={warnings}
      columns={cells.map((key) => lineLabels[key] + (key === "description" && !locked ? " *" : ""))}
      actions={locked ? 0 : 1}
      footer={!locked && (
        <>
          {full && <small>Nejvýše {observationLineLimit} položek na podklad</small>}
          <Button
            type="button"
            size="small"
            variant="text"
            startIcon={<Add />}
            disabled={full}
            onClick={() => append(blankLine, { focusName: `lines.${fields.length}.description` })}
          >
            Přidat položku
          </Button>
        </>
      )}
    >
      {fields.map((line, i) => (
        <ObservationRow
          key={line.id}
          index={i}
          control={control}
          register={register}
          remove={remove}
          locked={locked}
          review={review}
        />
      ))}
    </Lines>
  );
});

const Lines = styled(DetailTable)({
  "& th:first-of-type": { width: "27%" },
  "& th:nth-of-type(4)": { width: "max(7%, 56px)" },
  "& .line-field input[readonly]": { cursor: "pointer", borderColor: warningBorder, paddingRight: 32 },
  "@media(max-width:740px)": {
    "& tr": { gridTemplateColumns: "repeat(3, minmax(0,1fr))" },
  },
});
