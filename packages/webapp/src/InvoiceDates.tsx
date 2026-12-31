import { useState } from "react";
import { InvoiceField } from "./InvoiceField.js";
import type { Invoice, ReceivedInvoice } from "@open-accounting/ontology";
import { AccountingDateField } from "./AccountingDateField.js";

const day = { inputLabel: { shrink: true } };

type Props = {
  issuedOn: string;
  suppliedOn: string;
  dueOn: string;
  onIssue: (date: string) => void;
  onSupply: (date: string) => void;
  receipt?: { receivedOn: string; onReceive: (date: string) => void };
  initial?: Invoice | ReceivedInvoice;
};

export function InvoiceDates({ issuedOn, suppliedOn, dueOn, onIssue, onSupply, receipt, initial }: Props) {
  const [due, setDue] = useState(initial?.dueOn);
  const issue = (
    <InvoiceField type="date" name="issuedOn" label={receipt ? "Vystaveno" : "Datum vystavení"} required
      value={issuedOn} onChange={(e) => onIssue(e.target.value)} slotProps={day} />
  );
  const dueDate = (
    <InvoiceField type="date" name="dueOn" label={receipt ? "Splatnost" : "Datum splatnosti"} required
      value={due ?? dueOn} onChange={(e) => setDue(e.target.value)}
      slotProps={{ ...day, htmlInput: { min: issuedOn } }} />
  );
  const supply = (
    <InvoiceField type="date" name="suppliedOn" label={receipt ? "Datum plnění" : "Datum zdanitelného plnění"} required
      value={suppliedOn} onChange={(e) => onSupply(e.target.value)} slotProps={day} />
  );
  const control = (
    <InvoiceField type="date" name="vatControlStatementDate" label="Datum KH DPH"
      defaultValue={initial?.vatControlStatementDate} slotProps={day} />
  );
  const accounting = <AccountingDateField suppliedOn={suppliedOn} initial={initial?.accountingDate} />;

  if (!receipt) return <>{issue}{dueDate}{supply}{control}{accounting}</>;
  return (
    <>
      {issue}
      {supply}
      {accounting}
      {control}
      <InvoiceField type="date" name="receivedOn" label="Přijato" required value={receipt.receivedOn}
        onChange={(e) => receipt.onReceive(e.target.value)} slotProps={day} />
      {dueDate}
    </>
  );
}
