import { useState } from "react";
import { InvoiceField } from "./InvoiceField.js";
import { useOutletContext } from "react-router";
import type { PostingPresetRef } from "@open-accounting/ontology";
import type { Context } from "./Workspace.js";
import { presetKey } from "./documentForm.js";

// Keep the revision the user chose if the workspace refreshes while editing.
export function PostingPresetField({ received, line, compact, initial }: {
  received: boolean; line?: number; compact?: boolean; initial?: PostingPresetRef;
}) {
  const { workspace: { documents } } = useOutletContext<Context>();
  const direction = received ? "received" : "issued";
  const presets = (documents.postingPresets ?? []).filter((preset) => (preset.direction ?? "issued") === direction);
  const [selected, choose] = useState(initial ? presetKey(initial) : "");
  const current = presets.find((preset) => presetKey(preset) === selected);
  const stale = !!selected && !current;
  const name = line === undefined ? "postingPreset" : "linePostingPreset";
  const label = line === undefined ? "Předkontace" : "Předkontace · položka " + (line + 1);
  const fallback = line !== undefined ? "Z faktury" : "Bez předkontace";
  const title = current?.name ?? (stale ? "Předkontace se změnila" : fallback);
  const options = (
    <>
      <option value="" aria-label={fallback}>{line !== undefined ? fallback : ""}</option>
      {stale && <option value={selected}>Vyberte znovu</option>}
      {presets.map((preset) => (
        <option key={preset.id} value={presetKey(preset)}>{preset.name}</option>
      ))}
    </>
  );
  return compact ? (
    <select name={name} value={selected} aria-label={label} aria-invalid={stale}
      title={title}
      onChange={(e) => choose(e.target.value)}>
      {options}
    </select>
  ) : (
    <InvoiceField select name={name} className="posting" label="Předkontace" title={title} value={selected} error={stale}
      issue={stale ? "posting-preset-changed" : undefined}
      onChange={(e) => choose(e.target.value)}
      slotProps={{ select: { native: true }, inputLabel: { shrink: true }, htmlInput: { "aria-label": label } }}>
      {options}
    </InvoiceField>
  );
}
