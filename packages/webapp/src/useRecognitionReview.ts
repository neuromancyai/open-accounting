import { useEffect, useState } from "react";
import { get, type FieldPath, type UseFormReturn } from "react-hook-form";
import type { RecognitionDifference } from "@open-accounting/cloud";
import type { Observation } from "@open-accounting/ontology";
import type { FieldReview } from "./RecognitionWarning.js";

// Differences and confirmed blanks always use original row positions. Only the displayed
// input names change when a row is deleted. Appended rows have no machine reading.
export function useRecognitionReview(
  form: UseFormReturn<Observation>,
  differences: RecognitionDifference[] | undefined,
  sourceIndices: (number | null)[],
  disabled: boolean,
) {
  const [confirmed, setConfirmed] = useState(new Set<string>());
  const [active, setActive] = useState<{ name: string; label: string }>();
  const warnings = new Map<string, RecognitionDifference>();
  const explicitEmpty = new Set<string>();
  if (differences?.length) {
    const values = form.watch();
    const positions = new Map(sourceIndices.map((source, i) => [source, i]));
    for (const difference of differences) {
      const { path } = difference;
      const [, field, index, cell] = path.split("/");
      const position = positions.get(Number(index));
      if (field === "lines" && position === undefined) continue;
      const name = field === "lines" ? "lines." + position + "." + cell : field;
      const value = get(values, name);
      if (typeof value === "string" && (name === "kind" ? value !== "unknown" : value.trim())) continue;
      if (confirmed.has(path)) explicitEmpty.add(path);
      else warnings.set(name, difference);
    }
  }
  // Typing after a blank decision cancels it. Clearing the value must restore the warning.
  useEffect(() => {
    if (explicitEmpty.size !== confirmed.size) setConfirmed(explicitEmpty);
  }, [explicitEmpty, confirmed]);

  const difference = active && warnings.get(active.name);
  function choose(value: string | null) {
    if (disabled || !active || !difference) return;
    const name = active.name as FieldPath<Observation>;
    setActive(undefined);
    if (value === null) setConfirmed((previous) => new Set(previous).add(difference.path));
    form.setValue(name, value ?? (name === "kind" ? "unknown" : ""), {
      shouldValidate: true,
      shouldDirty: true,
    });
    requestAnimationFrame(() => form.setFocus(name));
  }
  const review: FieldReview | undefined = differences?.length
    ? { warnings, disabled, open: (name, label) => !disabled && setActive({ name, label }) }
    : undefined;
  const dialog = active && difference && !disabled
    ? { ...active, difference, choose, close: () => setActive(undefined) }
    : undefined;
  return { review, explicitEmpty, dialog };
}
