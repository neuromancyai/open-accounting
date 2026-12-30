import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { TextField, Tooltip, type TextFieldProps } from "@mui/material";
import { constraintFor } from "@open-accounting/ontology";
import { validationText } from "./messages.js";
import { styled } from "@mui/material/styles";

const Field = styled(TextField)({ "& .MuiFormHelperText-root": { margin: "3px 0", fontSize: 13, lineHeight: 1.4 } });

const FeedbackLine = styled("span")({
  display: "flex",
  gap: 5,
  minBlockSize: "1lh",
  whiteSpace: "nowrap",
  "& .field-message": { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
  "& .field-message[tabindex]": { cursor: "help" },
  "& a": { flex: "none" },
});

type ValidationFieldProps = TextFieldProps & { issue?: string; suggestions?: ReactNode; feedbackId?: string };

function Feedback({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const node = ref.current!;
    const measure = () => setClipped(node.scrollWidth > node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [children]);
  return (
    <Tooltip title={clipped ? children : ""} describeChild enterTouchDelay={0} placement="top">
      <span ref={ref} className="field-message" tabIndex={clipped ? 0 : undefined}>
        {children}
      </span>
    </Tooltip>
  );
}

export function ValidationField({ issue, helperText, suggestions, feedbackId, ...props }: ValidationFieldProps) {
  const constraint = issue ? constraintFor(issue) : undefined;
  const source = constraint?.kind === "law" ? constraint.source : undefined;
  const message = issue ? validationText(issue) : helperText;
  return (
    <Field
      {...props}
      error={props.error || !!issue}
      helperText={
        <>
          {suggestions}
          <FeedbackLine id={feedbackId} className="field-feedback" aria-live="polite">
            {message && <Feedback>{message}</Feedback>}
            {source && (
              <a href={source.section} target="_blank" rel="noopener" title={source.title + " · " + source.provision}>
                {source.provision.split("(")[0]}
              </a>
            )}
          </FeedbackLine>
        </>
      }
    />
  );
}
