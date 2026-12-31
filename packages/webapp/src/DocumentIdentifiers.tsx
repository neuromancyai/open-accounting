import { useMemo, useState } from "react";
import { TextField } from "@mui/material";
import { useOutletContext } from "react-router";
import { DateOnly, previewSeries, seriesFor, type Invoice, type ReceivedInvoice } from "@open-accounting/ontology";
import type { Context } from "./Workspace.js";
import type { documentDefaults, InvoiceKind } from "./documentForm.js";
import { errorText } from "./messages.js";
import { InvoiceField } from "./InvoiceField.js";

const select = { select: { native: true }, inputLabel: { shrink: true } };
type Props = {
  received: boolean;
  kind: InvoiceKind;
  date: string;
  invoice: boolean;
  initial?: ReturnType<typeof documentDefaults>;
  editing?: Invoice | ReceivedInvoice;
};

// The number and variable symbol stay in sync even when shown in different sections.
export function useDocumentIdentifiers({ received, kind, date, invoice, initial, editing }: Props) {
  const { workspace: { book, documents } } = useOutletContext<Context>();
  const rules = seriesFor(documents.series, received ? "received" : "issued", kind);
  const originalOutsideSeries = editing && !rules.some((r) => r.id === editing.numberSeriesId);
  const [selectedId, selectSeries] = useState(editing?.numberSeriesId);
  const rule = rules.find((r) => r.id === selectedId) ?? (editing ? undefined : rules[0]);
  const suggestion = useMemo(() => {
    if (!rule || !DateOnly.safeParse(date).success) return { number: "" };
    try {
      const { number, occupied } = previewSeries(book, rule, date, kind);
      return {
        number,
        message: occupied
          ? `Číslo ${occupied} už je použité. Zadejte jiné nebo upravte číselnou řadu v nastavení.`
          : undefined,
      };
    } catch (reason) {
      return { number: "", message: errorText(reason) };
    }
  }, [book, rule, date, kind]);
  // Only suggested values follow a change of date or series. Keep manual and transcribed values intact.
  const [override, setOverride] = useState(editing?.number ?? (received ? undefined : initial?.number));
  const number = override ?? suggestion.number;
  const [supplierNumber, setSupplierNumber] = useState(editing && "supplier" in editing ? editing.document : initial?.number ?? "");
  const [symbol, change] = useState<string | undefined>(editing ? editing.variableSymbol ?? "" : initial?.variableSymbol);
  const digits = initial && !invoice ? "" : (received ? supplierNumber : number).replace(/\D/g, "");
  const series = (
    <>
      {rules.length > 1 || (originalOutsideSeries && rules.length > 0) ? (
        <TextField
          className="number-series"
          select
          label="Číselná řada"
          name="numberSeriesId"
          value={rule?.id ?? ""}
          onChange={(e) => selectSeries(e.target.value)}
          slotProps={select}
        >
          {originalOutsideSeries && <option value="">Původní číslo</option>}
          {rules.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </TextField>
      ) : (
        <input type="hidden" name="numberSeriesId" value={rule?.id ?? ""} />
      )}
      <input type="hidden" name="numberSeriesVersion" value={rule?.version ?? ""} />
    </>
  );
  const numberField = (
    <InvoiceField
      name="number"
      label={received ? "Interní číslo" : invoice ? "Číslo faktury" : "Číslo dokladu"}
      required
      slotProps={{ htmlInput: { maxLength: 40 } }}
      value={number}
      helperText={number ? undefined : suggestion.message}
      onChange={(e) => setOverride(e.target.value)}
    />
  );
  const variableSymbol = (
    <InvoiceField
      className="symbol"
      name="variableSymbol"
      label="Variabilní symbol"
      value={symbol ?? (digits.length <= 10 ? digits : "")}
      onChange={(e) => change(e.target.value)}
      slotProps={{ htmlInput: { inputMode: "numeric", maxLength: 10, pattern: "[0-9]*" } }}
    />
  );
  const group = (
    <div className="grid header-fields">
      {series}
      {numberField}
      {received && (
        <InvoiceField
          name="document"
          label={invoice ? "Číslo faktury dodavatele" : "Číslo dokladu dodavatele"}
          value={supplierNumber}
          slotProps={{ htmlInput: { maxLength: 64 } }}
          required
          onChange={(e) => setSupplierNumber(e.target.value)}
        />
      )}
      {variableSymbol}
    </div>
  );
  return { number: numberField, series, variableSymbol, group };
}
