import { useState } from "react";
import { TextField } from "@mui/material";
import { issuedVatClassifications, receivedVatClassifications, type VatClassification } from "@open-accounting/ontology";

const descriptions: Record<VatClassification, string> = {
  UD: "Tuzemské plnění",
  UDA4: "Tuzemské plnění · KH A.4",
  UDA5: "Tuzemské plnění · KH A.5",
  UN: "Nezahrnovat do přiznání DPH",
  PD: "Tuzemské plnění",
  PDB2: "Tuzemské plnění · KH B.2",
  PDzjed: "Zjednodušený doklad · KH B.3",
  PN: "Nezahrnovat do přiznání DPH",
};

export function classificationLabel(code: VatClassification) {
  return code + " – " + descriptions[code];
}

type Props = {
  received: boolean;
  initial?: VatClassification;
  line?: number;
  inherited?: VatClassification;
  compact?: boolean;
  onSelect?: (code?: VatClassification) => void;
};

export function VatClassificationField({ received, initial, line, inherited, compact, onSelect }: Props) {
  const [selected, setSelected] = useState(initial);
  const codes = received ? receivedVatClassifications : issuedVatClassifications;
  const name = line === undefined ? "vatClassification" : "lineVatClassification";
  const label = line === undefined ? "Členění DPH" : "Členění DPH · položka " + (line + 1);
  const fallback = line === undefined ? "Bez výběru" : "Z faktury";
  const title = selected ? classificationLabel(selected) : inherited ? "Z faktury · " + classificationLabel(inherited) : fallback;
  const change = (value: string) => {
    const code = codes.find((code) => code === value);
    setSelected(code);
    onSelect?.(code);
  };
  const options = (
    <>
      <option value="" aria-label={fallback}>{inherited ? "↳ " + inherited : ""}</option>
      {codes.map((code) => (
        <option key={code} value={code} title={classificationLabel(code)}>
          {compact ? code : classificationLabel(code)}
        </option>
      ))}
    </>
  );
  return compact ? (
    <select name={name} value={selected ?? ""} aria-label={label} title={title} onChange={(e) => change(e.target.value)}>
      {options}
    </select>
  ) : (
    <TextField select name={name} className="vat-classification" label="Členění DPH" title={title}
      value={selected ?? ""} onChange={(e) => change(e.target.value)}
      slotProps={{ select: { native: true }, inputLabel: { shrink: true }, htmlInput: { "aria-label": label } }}>
      {options}
    </TextField>
  );
}
