import { memo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { useController, useFormContext } from "react-hook-form";
import { Button, IconButton } from "@mui/material";
import { styled } from "@mui/material/styles";
import Add from "@mui/icons-material/AddRounded";
import Delete from "@mui/icons-material/DeleteOutlineRounded";
import Items from "@mui/icons-material/FormatListBulletedRounded";
import {
  Amount, QuantityInput, czk, invoiceLineNet, minor,
  type Invoice, type PurchaseLine, type ReceivedInvoice, type SaleItem, type VatClassification,
} from "@open-accounting/ontology";
import { DetailTable, TableInput } from "./DetailTable.js";
import type { InvoiceFields } from "./InvoiceField.js";
import { PostingPresetField } from "./PostingPresetField.js";
import { VatClassificationField } from "./VatClassificationField.js";
import type { SectionHandle } from "./EvidenceSection.js";
import { decimal } from "./Forms.js";
import { money } from "./display.js";
import { validationText } from "./messages.js";
import { border, theme } from "./theme.js";

type Options = { received: boolean; taxable: boolean; classification?: VatClassification };
type InitialLine = (PurchaseLine & Pick<SaleItem, "kind">) | Invoice["items"][number];
const maxLines = 100;

type Column = keyof InvoiceFields["rows"][string];
function useLineField(row: number, name: Column, defaultValue = "") {
  // Use the stable row ID for errors and the repeated column name for FormData.
  const { field, fieldState } = useController<InvoiceFields, `rows.${number}.${Column}`>({
    name: `rows.${row}.${name}`,
    defaultValue,
    rules: {
      validate(text, data) {
        if (!text.trim()) return "required-text";
        if (name === "quantity" && !QuantityInput.safeParse(text).success) return "invalid-quantity";
        if (name === "unitNet") {
          const price = Amount.safeParse(decimal(text)).data;
          if (!price) return "invalid-czk";
          const units = QuantityInput.safeParse(data.rows[row].quantity).data;
          if (invoiceLineNet(minor(price), units ?? 1) === 0n) return "positive-amount";
        }
      },
    },
  });
  return { ...field, name, required: true, message: validationText(fieldState.error?.message) };
}

// Show net amounts here. Received VAT rounds per rate, so summing per-row gross amounts can differ by a haléř.
const LineCells = memo(function LineCells({
  received, taxable, index, row, autoFocus, initial, reduced, classification,
}: Options & { index: number; row: number; autoFocus: boolean; initial?: InitialLine; reduced: boolean }) {
  const description = useLineField(row, "description", initial?.description);
  const quantity = useLineField(row, "quantity", String(initial?.quantity ?? 1).replace(".", ","));
  const price = useLineField(row, "unitNet", initial?.unitNet.replace(".", ","));
  const [rate, setRate] = useState(String(initial?.rate ?? (reduced ? 12 : 21)));
  const units = QuantityInput.safeParse(quantity.value).data;
  const net = Amount.safeParse(decimal(price.value)).data;
  const total = units && net && minor(net) > 0n
    ? money(czk(invoiceLineNet(minor(net), units))) + " Kč"
    : "—";
  const label = (name: string) => name + " · položka " + (index + 1);
  return (
    <>
      <td data-label="Popis *">
        <TableInput
          {...description}
          aria-label={label("Popis")}
          placeholder="Popis položky"
          maxLength={300}
          autoFocus={autoFocus}
        />
      </td>
      <td data-label="Předkontace">
        <PostingPresetField received={received} line={index} initial={initial?.postingPreset} compact />
      </td>
      <td data-label="Členění DPH">
        <VatClassificationField received={received} line={index} initial={initial?.vatClassification}
          inherited={classification} compact />
      </td>
      <td data-label="Kód">
        <TableInput name="productCode" defaultValue={initial?.productCode} aria-label={label("Kód")} maxLength={64} />
      </td>
      <td data-label="Množství *">
        <TableInput {...quantity} aria-label={label("Množství")} inputMode="decimal" />
      </td>
      <td data-label="MJ">
        <TableInput name="unit" defaultValue={initial?.unit} aria-label={label("MJ")} maxLength={16} />
      </td>
      <td data-label={taxable ? "Cena/MJ bez DPH *" : "Cena/MJ *"}>
        <TableInput
          {...price}
          aria-label={label(taxable ? "Cena/MJ bez DPH" : "Cena/MJ")}
          inputMode="decimal"
          placeholder="0,00"
        />
      </td>
      {taxable && (
        <td data-label="DPH">
          <select name="lineRate" aria-label={label("DPH")} value={rate} onChange={(e) => setRate(e.target.value)}>
            <option value="21">21 %</option>
            <option value="12">12 %</option>
          </select>
        </td>
      )}
      <td data-label={taxable ? "Základ" : "Celkem"} className={taxable ? undefined : "wide"}>
        <output title={total}>{total}</output>
      </td>
    </>
  );
});

export function InvoiceLines({ received, taxable, edit, editing, classification, section }: Options & {
  edit: () => void; editing?: Invoice | ReceivedInvoice;
  section: RefObject<SectionHandle | null>;
}) {
  // Older received invoices may have only a description and a net amount.
  const rows: InitialLine[] | undefined = editing && ("buyer" in editing ? editing.items : editing.lines ?? [
    { description: editing.description, quantity: 1, unitNet: editing.net },
  ]);
  const initialCount = rows?.length ?? 1;
  const [ids, setIds] = useState(() => Array.from({ length: initialCount }, (_, index) => index));
  const nextId = useRef(initialCount);
  const { trigger } = useFormContext<InvoiceFields>();
  const addButton = useRef<HTMLButtonElement>(null);
  const columns = [
    "Popis *", "Předkontace", "Členění DPH", "Kód", "Množství *", "MJ",
    taxable ? "Cena/MJ bez DPH *" : "Cena/MJ *", ...(taxable ? ["DPH"] : []), taxable ? "Základ" : "Celkem",
  ];

  async function advance(e: KeyboardEvent<HTMLTableRowElement>, id: number) {
    if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement) || e.nativeEvent.isComposing) return;
    e.preventDefault();
    const row = e.currentTarget;
    const { name, required } = e.target;
    if (required && !await trigger(`rows.${id}.${name as Column}`)) return;
    const inputs = Array.from(row.querySelectorAll("input:not([type=hidden]), select"));
    const next = inputs[inputs.indexOf(e.target) + 1] ?? row.nextElementSibling?.querySelector("input");
    if (next instanceof HTMLElement) next.focus();
    else addButton.current?.focus();
  }

  return (
    <Lines
      title="Položky"
      icon={<Items />}
      defaultExpanded
      sectionRef={section}
      count={ids.length}
      columns={columns}
      actions={1}
      className={taxable ? "taxable" : undefined}
      footer={
        <Button
          type="button"
          ref={addButton}
          size="small"
          fullWidth
          startIcon={<Add />}
          data-action="add-item"
          disabled={ids.length >= maxLines}
          onClick={() => {
            setIds([...ids, nextId.current++]);
            edit();
          }}
        >
          Přidat položku
        </Button>
      }
    >
      {ids.map((id, index) => (
        <tr key={id} onKeyDown={(event) => advance(event, id)}>
          <LineCells received={received} taxable={taxable} index={index} row={id} autoFocus={id >= initialCount} classification={classification}
            initial={rows?.[id]} reduced={editing?.rate === 12} />
          <td className="action">
            {editing && !received && <input type="hidden" name="kind" value={rows?.[id]?.kind ?? ""} />}
            <IconButton
              type="button"
              size="small"
              data-action="remove-item"
              title="Odebrat položku"
              aria-label={"Odebrat položku " + (index + 1)}
              disabled={ids.length === 1}
              onClick={() => {
                setIds(ids.filter((other) => other !== id));
                edit();
              }}
            >
              <Delete fontSize="small" />
            </IconButton>
          </td>
        </tr>
      ))}
    </Lines>
  );
}

const Lines = styled(DetailTable)({
  "& select": {
    width: "100%",
    height: 36,
    paddingInline: 4,
    font: "inherit",
    color: "inherit",
    background: "transparent",
    border: "1px solid #e8ebf3",
    borderRadius: 5,
    "&:hover": { borderColor: "#a6acc5" },
    "&:focus": { outline: "2px solid " + theme.palette.primary.main, outlineOffset: -2 },
    '&[aria-invalid="true"]': { borderColor: theme.palette.error.main },
  },
  "& output": {
    display: "block",
    lineHeight: "36px",
    fontWeight: 600,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  "@media(min-width:741px)": {
    "& table": { minWidth: 820 },
    "&.taxable table": { minWidth: 900 },
    "& th:where(:not(:first-of-type, .action))": { width: 90 },
    "& th:nth-of-type(2)": { width: 128 },
    "& th:nth-of-type(3)": { width: 98 },
    "& th:nth-of-type(4)": { width: 64 },
    "& th:nth-of-type(5)": { width: 80, paddingRight: 2 },
    "& th:nth-last-of-type(2)": { width: 108, textAlign: "right" },
    "& th:nth-last-of-type(3)": { width: 114 },
    "& th:nth-last-of-type(4)": { width: 60 },
    "&.taxable th:nth-last-of-type(3)": { width: 68 },
    "&.taxable th:nth-last-of-type(4)": { width: 132 },
    "&.taxable th:nth-last-of-type(5)": { width: 54 },
    "& output": { textAlign: "right", paddingRight: 7 },
    "& input[name=unitNet]": { textAlign: "right" },
  },
  "@media(max-width:740px)": {
    "& tr": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
    "& td.wide": { gridColumn: "1/-1" },
    "& select": { background: "#fff", border },
    "& output": { lineHeight: "20px" },
  },
});
