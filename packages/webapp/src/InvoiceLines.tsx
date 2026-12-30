import { memo, useRef, useState, type ComponentProps, type KeyboardEvent } from "react";
import { Button, IconButton } from "@mui/material";
import { styled } from "@mui/material/styles";
import Add from "@mui/icons-material/AddRounded";
import Delete from "@mui/icons-material/DeleteOutlineRounded";
import Items from "@mui/icons-material/FormatListBulletedRounded";
import { Amount, SaleItem, czk, minor } from "@open-accounting/ontology";
import { DetailTable, TableInput } from "./DetailTable.js";
import type { SectionHandle } from "./EvidenceSection.js";
import { decimal } from "./Forms.js";
import { money } from "./display.js";
import { validationText } from "./messages.js";
import { border, theme } from "./theme.js";

type Options = { received: boolean; taxable: boolean };
const maxLines = 100;

function fieldError({ name, value }: HTMLInputElement) {
  if (!value.trim()) return validationText("required-text");
  if (name === "quantity" && (!/^\d+$/.test(value) || !SaleItem.shape.quantity.safeParse(Number(value)).success))
    return validationText("invalid-quantity");
  if (name === "unitNet") {
    const price = decimal(value);
    if (!Amount.safeParse(price).success) return validationText("invalid-czk");
    if (minor(price) === 0n) return validationText("positive-amount");
  }
}

function RequiredInput({ onChange, ...input }: ComponentProps<typeof TableInput>) {
  const [message, show] = useState<string>();
  return (
    <TableInput
      {...input}
      required
      message={message}
      onBlur={(e) => show(fieldError(e.currentTarget))}
      onInvalid={(e) => show(fieldError(e.currentTarget))}
      onChange={(e) => {
        const error = fieldError(e.currentTarget);
        e.currentTarget.setCustomValidity(error ?? "");
        if (message) show(error);
        onChange?.(e);
      }}
    />
  );
}

// Show net amounts here. Received VAT rounds per rate, so summing per-row gross amounts can differ by a haléř.
const LineCells = memo(function LineCells({
  received, taxable, index, autoFocus,
}: Options & { index: number; autoFocus: boolean }) {
  const [quantity, setQuantity] = useState("1");
  const [price, setPrice] = useState("");
  const [rate, setRate] = useState("21");
  const units = SaleItem.shape.quantity.safeParse(Number(quantity)).data;
  const net = Amount.safeParse(decimal(price)).data;
  const total = units && /^\d+$/.test(quantity) && net && minor(net) > 0n
    ? money(czk(minor(net) * BigInt(units))) + " Kč"
    : "—";
  const label = (name: string) => name + " · položka " + (index + 1);
  return (
    <>
      <td data-label="Popis *">
        <RequiredInput
          name="description"
          aria-label={label("Popis")}
          placeholder="Popis položky"
          maxLength={300}
          autoFocus={autoFocus}
        />
      </td>
      {!received && (
        <td data-label="Druh">
          <select name="kind" aria-label={label("Druh")} defaultValue="service">
            <option value="service">Služba</option>
            <option value="goods">Zboží</option>
          </select>
        </td>
      )}
      <td data-label="Kód" className={received ? "wide" : undefined}>
        <TableInput name="productCode" aria-label={label("Kód")} maxLength={64} />
      </td>
      <td data-label="Množství *">
        <RequiredInput
          name="quantity"
          aria-label={label("Množství")}
          inputMode="numeric"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
      </td>
      <td data-label="MJ">
        <TableInput name="unit" aria-label={label("MJ")} maxLength={16} />
      </td>
      <td data-label={taxable ? "Cena/MJ bez DPH *" : "Cena/MJ *"}>
        <RequiredInput
          name="unitNet"
          aria-label={label(taxable ? "Cena/MJ bez DPH" : "Cena/MJ")}
          inputMode="decimal"
          placeholder="0,00"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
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
      <td data-label={taxable ? "Základ" : "Celkem"} className={taxable ? "wide" : undefined}>
        <output title={total}>{total}</output>
      </td>
    </>
  );
});

export function InvoiceLines({ received, taxable, edit }: Options & { edit: () => void }) {
  const [ids, setIds] = useState([0]);
  const nextId = useRef(1);
  const section = useRef<SectionHandle>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const columns = [
    "Popis *", ...(!received ? ["Druh"] : []), "Kód", "Množství *", "MJ",
    taxable ? "Cena/MJ bez DPH *" : "Cena/MJ *", ...(taxable ? ["DPH"] : []), taxable ? "Základ" : "Celkem",
  ];

  function advance(e: KeyboardEvent<HTMLTableRowElement>) {
    if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement) || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (!e.target.reportValidity()) return;
    const inputs = Array.from(e.currentTarget.querySelectorAll("input, select"));
    const next = inputs[inputs.indexOf(e.target) + 1] ?? e.currentTarget.nextElementSibling?.querySelector("input");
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
        <tr
          key={id}
          onKeyDown={advance}
          onInvalidCapture={(e) => {
            const input = e.target;
            if (!(input instanceof HTMLInputElement)) return;
            // Let the accordion focus the control once it is visible.
            if (input.closest(".MuiCollapse-hidden")) e.preventDefault();
            if (input.form?.querySelector("input:invalid, select:invalid, textarea:invalid") === input)
              section.current?.reveal(input);
          }}
        >
          <LineCells received={received} taxable={taxable} index={index} autoFocus={id !== 0} />
          <td className="action">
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
    "& table": { minWidth: 740 },
    "&.taxable table": { minWidth: 820 },
    "& th:where(:not(:first-of-type, .action))": { width: 90 },
    "& th:nth-last-of-type(2)": { width: 118, textAlign: "right" },
    "& th:nth-last-of-type(3)": { width: 114 },
    "& th:nth-last-of-type(4)": { width: 60 },
    "&.taxable th:nth-last-of-type(3)": { width: 72 },
    "&.taxable th:nth-last-of-type(4)": { width: 138 },
    "&.taxable th:nth-last-of-type(5)": { width: 60 },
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
