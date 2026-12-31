import { useState } from "react";
import { InvoiceField } from "./InvoiceField.js";

export function AccountingDateField({ suppliedOn, initial }: { suppliedOn: string; initial?: string }) {
  const [override, setOverride] = useState(initial === suppliedOn ? undefined : initial);
  return (
    <InvoiceField
      type="date"
      name="accountingDate"
      label="Datum účetního případu"
      value={override ?? suppliedOn}
      onChange={(event) => setOverride(event.target.value)}
      onBlur={() => {
        if (!override || override === suppliedOn) setOverride(undefined);
      }}
      slotProps={{ inputLabel: { shrink: true } }}
    />
  );
}
