import { useState } from "react";
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField } from "@mui/material";
import { Amount, czk, minor, purchaseAmounts, type ReceivedInvoice, type SupplierAmounts } from "@open-accounting/ontology";
import { decimal } from "./Forms.js";
import { money } from "./display.js";
import { validationText } from "./messages.js";

type Props = {
  tax: ReceivedInvoice["tax"];
  initial?: SupplierAmounts;
  close: () => void;
  apply: (amounts?: SupplierAmounts) => void;
};

// Empty fields follow the calculation, including a payable recomputed from edited VAT.
export function SupplierAmountsDialog({ tax, initial, apply, close }: Props) {
  const [values, setValues] = useState<Record<string, string>>({
    12: initial?.supplierVat?.[12]?.replace(".", ",") ?? "",
    21: initial?.supplierVat?.[21]?.replace(".", ",") ?? "",
    total: initial?.supplierTotal?.replace(".", ",") ?? "",
  });
  const [submitted, submit] = useState(false);
  const amounts: SupplierAmounts = {};
  const errors: Record<string, string | undefined> = {};
  function amount(key: string, calculated: string) {
    const raw = decimal(values[key]);
    if (!raw) return;
    if (!Amount.safeParse(raw).success) errors[key] = validationText("invalid-czk");
    else if (key === "total" && minor(raw) === 0n) errors[key] = validationText("positive-amount");
    else if (minor(raw) !== minor(calculated)) return czk(minor(raw));
  }
  const parts = tax.rate === "mixed" ? tax.breakdown : [tax];
  for (const { rate, vat } of parts) {
    if (!rate) continue;
    const value = amount(String(rate), vat);
    if (value) (amounts.supplierVat ??= {})[rate] = value;
  }
  let gross = tax.gross;
  try {
    gross = purchaseAmounts(tax, amounts).total;
  } catch {
    // The sum of individually valid amounts may exceed the money field's precision.
    errors.total = "Součet částek je příliš vysoký";
  }
  const total = amount("total", gross);
  const difference = total ? minor(total) - minor(gross) : 0n;
  if (total) amounts.supplierTotal = total;

  function field(key: string, label: string, calculated: string) {
    const error = submitted && errors[key];
    return (
      <TextField key={key} label={label} value={values[key]} placeholder={money(calculated)}
        onChange={(e) => setValues({ ...values, [key]: e.target.value })}
        slotProps={{ inputLabel: { shrink: true }, htmlInput: { inputMode: "decimal" } }}
        error={!!error} helperText={error || "Vypočteno " + money(calculated) + " Kč"} />
    );
  }
  return (
    <Dialog open fullWidth maxWidth="xs" onClose={close}>
      <form onSubmit={(event) => {
        event.preventDefault();
        submit(true);
        if (!Object.keys(errors).length) apply(amounts.supplierVat || total ? amounts : undefined);
      }}>
        <DialogTitle>Částky podle faktury dodavatele</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {parts.map(({ rate, vat }) => rate && field(String(rate), "DPH " + rate + " % v Kč", vat))}
            {field("total", "Celkem k úhradě v Kč", gross)}
            {difference !== 0n && (
              <span>Rozdíl oproti výpočtu {difference < 0n ? "−" : "+"}
                {money(czk(difference < 0n ? -difference : difference))} Kč</span>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          {initial && <Button sx={{ mr: "auto" }} onClick={() => apply()}>Obnovit výpočet</Button>}
          <Button onClick={close}>Zrušit</Button>
          <Button type="submit" variant="contained">Použít</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
