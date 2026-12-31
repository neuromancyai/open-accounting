import { TextField } from "@mui/material";
import Tune from "@mui/icons-material/TuneRounded";
import type { Invoice } from "@open-accounting/ontology";
import { EvidenceSection } from "./EvidenceSection.js";

export function InvoiceExtras({ precision = "haler" }: { precision?: Invoice["precision"] }) {
  return (
    <EvidenceSection title="Další údaje" icon={<Tune />}>
      <TextField fullWidth select name="precision" label="Zaokrouhlení" defaultValue={precision}
        slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
        <option value="haler">Na haléře</option>
        <option value="koruna">Na celé koruny</option>
      </TextField>
    </EvidenceSection>
  );
}
