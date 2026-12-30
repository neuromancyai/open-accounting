import { useId, useRef, type FocusEvent, type Ref } from "react";
import { Button, Tooltip } from "@mui/material";
import { styled } from "@mui/material/styles";
import { useForkRef } from "@mui/material/utils";
import { documentTypeToken } from "@open-accounting/ontology";
import { ValidationField } from "./ValidationField.js";

const tokens = [
  [documentTypeToken, "Typ dokladu"],
  ["{YYYY}", "Rok"], ["{YY}", "Krátký rok"], ["{MM}", "Měsíc"], ["{N}", "Číslo"], ["{N:5}", "Číslo na 5 míst"],
];

const Suggestions = styled("span")({
  display: "flex", flexWrap: "wrap", gap: 6, paddingBlock: "6px 3px",
  "& button": { fontFamily: "monospace", padding: "2px 8px", minWidth: 0, fontSize: 12 },
});

type Props = {
  name: string;
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  inputRef: Ref<HTMLInputElement>;
  issue?: string;
};

export function SeriesTemplateField({ onChange, onBlur, inputRef, ...props }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const ref = useForkRef(input, inputRef);
  const feedbackId = useId();
  function insert(token: string) {
    const field = input.current!;
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? start;
    onChange(field.value.slice(0, start) + token + field.value.slice(end));
    field.focus();
    requestAnimationFrame(() => field.setSelectionRange(start + token.length, start + token.length));
  }
  return (
    <ValidationField
      {...props}
      inputRef={ref}
      feedbackId={feedbackId}
      label="Šablona"
      required
      placeholder="FV-{YYYY}-{N:5}"
      onChange={(event) => onChange(event.target.value)}
      slotProps={{
        htmlInput: { "aria-describedby": feedbackId },
        inputLabel: { shrink: true },
        root: {
          onBlur: (event: FocusEvent<HTMLDivElement>) => {
            if (!event.currentTarget.contains(event.relatedTarget)) onBlur();
          },
        },
      }}
      suggestions={
        <Suggestions role="group" aria-label="Vložit do šablony">
          {tokens.map(([token, title]) => (
            <Tooltip key={token} title={title} describeChild>
              <Button type="button" size="small" variant="outlined" color={props.issue ? "error" : "primary"}
                onMouseDown={(event) => event.preventDefault()} onClick={() => insert(token)}>
                {token}
              </Button>
            </Tooltip>
          ))}
        </Suggestions>
      }
    />
  );
}
