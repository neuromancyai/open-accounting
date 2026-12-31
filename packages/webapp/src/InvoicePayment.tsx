import { useRef, type ReactNode, type RefObject } from "react";
import { TextField } from "@mui/material";
import Bank from "@mui/icons-material/AccountBalanceOutlined";
import { styled } from "@mui/material/styles";
import type { Invoice } from "@open-accounting/ontology";
import { IssuerBankAccount } from "./DocumentPartner.js";
import { EvidenceSection, type SectionHandle } from "./EvidenceSection.js";
import { paymentMethods } from "./documentForm.js";
import { InvoiceField } from "./InvoiceField.js";

type Symbols = {
  initial?: Pick<Invoice, "constantSymbol" | "specificSymbol">;
};

export function PaymentSymbols({ initial }: Symbols) {
  return (
    <>
      <InvoiceField className="symbol" name="constantSymbol" label="Konstantní symbol" defaultValue={initial?.constantSymbol}
        slotProps={{ htmlInput: { inputMode: "numeric", maxLength: 4, pattern: "[0-9]*" } }} />
      <InvoiceField className="symbol" name="specificSymbol" label="Specifický symbol" defaultValue={initial?.specificSymbol}
        slotProps={{ htmlInput: { inputMode: "numeric", maxLength: 10, pattern: "[0-9]*" } }} />
    </>
  );
}

const TransferFields = styled("div")({
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: 16,
  "& .MuiAutocomplete-root": { minWidth: 0, gridColumn: "1 / -1" },
  "@container (max-width: 560px)": { gridTemplateColumns: "minmax(0, 1fr)" },
});

type Props = Symbols & {
  edit: () => void;
  section?: RefObject<SectionHandle | null>;
  editing?: Invoice;
  variableSymbol: ReactNode;
};

export function IssuedPayment({ section, editing, initial, variableSymbol, edit }: Props) {
  const local = useRef<SectionHandle>(null);
  const ref = section ?? local;
  const method = editing ? editing.paymentMethod : "transfer";
  // Keep the original instructions on older invoices when editing unrelated fields.
  if (method !== "transfer") {
    return (
      <>
        <TextField label="Forma úhrady" value={method ? paymentMethods[method] : "Neuvedena"}
          slotProps={{ input: { readOnly: true } }} />
        <input type="hidden" name="paymentMethod" value={method ?? ""} />
        <input type="hidden" name="bankAccount" value={editing?.bankAccount ?? ""} />
        <input type="hidden" name="bankAccountId" value={editing?.bankAccountId ?? ""} />
        <input type="hidden" name="variableSymbol" value={editing?.variableSymbol ?? ""} />
        <input type="hidden" name="constantSymbol" value={editing?.constantSymbol ?? ""} />
        <input type="hidden" name="specificSymbol" value={editing?.specificSymbol ?? ""} />
      </>
    );
  }
  return (
    <EvidenceSection ref={ref} title={<>Úhrada <span className="count">{paymentMethods[method]}</span></>}
      icon={<Bank />} defaultExpanded>
      <input type="hidden" name="paymentMethod" value={method} />
      <TransferFields onInvalidCapture={(event) => {
        const input = event.target;
        if (!(input instanceof HTMLInputElement)) return;
        if (input.closest(".MuiCollapse-hidden")) event.preventDefault();
        ref.current?.reveal(input);
      }}>
        <IssuerBankAccount editing={editing} edit={edit} />
        {variableSymbol}
        <PaymentSymbols initial={editing ?? initial} />
      </TransferFields>
    </EvidenceSection>
  );
}
