import { useId, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { Accordion, AccordionDetails, AccordionSummary, useMediaQuery } from "@mui/material";
import ExpandMore from "@mui/icons-material/ExpandMoreRounded";
import Warning from "@mui/icons-material/WarningAmberRounded";
import { styled } from "@mui/material/styles";
import { border } from "./theme.js";

export type SectionHandle = { reveal: (input: HTMLElement) => void };
type Props = {
  ref?: Ref<SectionHandle>;
  title: ReactNode;
  icon: ReactNode;
  count?: number;
  warnings?: number;
  disablePadding?: boolean;
  defaultExpanded?: boolean;
  children: ReactNode;
};

export function EvidenceSection({ ref, title, icon, count, warnings, disablePadding, defaultExpanded, children }: Props) {
  const id = useId();
  const empty = count === 0;
  const [expanded, setExpanded] = useState(empty || !!defaultExpanded);
  // A reset can clear a closed table. Keep it open when the first row is added again.
  if (empty && !expanded) setExpanded(true);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const content = useRef<HTMLDivElement>(null);
  const pending = useRef<HTMLElement | null>(null);
  useImperativeHandle(
    ref,
    () => ({
      reveal(input) {
        if (!content.current?.contains(input) || expanded) return;
        pending.current = input;
        setExpanded(true);
      },
    }),
    [expanded],
  );

  return (
    <Panel
      disableGutters
      elevation={0}
      expanded={expanded}
      onChange={(_, open) => {
        if (empty) return;
        pending.current = null;
        setExpanded(open);
      }}
      slotProps={{
        transition: {
          timeout: reducedMotion ? 0 : 170,
          onEntered: () => {
            // RHF cannot focus controls while the panel is hidden.
            pending.current?.focus();
            pending.current?.scrollIntoView({ block: "nearest" });
            pending.current = null;
          },
        },
      }}
    >
      <AccordionSummary
        component="div"
        id={id}
        disabled={empty}
        aria-controls={id + "-content"}
        expandIcon={<ExpandMore />}
      >
        {icon}
        {title}
        {count !== undefined && <span className="count">{count}</span>}
        {!!warnings && (
          <span className="count warnings" role="img" aria-label={"Počet nesrovnalostí " + warnings}>
            <Warning />
            {warnings}
          </span>
        )}
      </AccordionSummary>
      <AccordionDetails
        ref={content}
        sx={{ borderTop: border, padding: disablePadding ? 0 : { xs: "14px 12px 12px", sm: "16px" } }}
      >
        {children}
      </AccordionDetails>
    </Panel>
  );
}

const Panel = styled(Accordion)(({ theme }) => ({
  "--section-background": "#f7f8fc",
  minWidth: 0,
  border,
  "&&": { borderRadius: 10, overflow: "clip" },
  "&::before": { display: "none" },
  "& + &": { marginTop: -8 },
  "& .MuiAccordionSummary-root": {
    minHeight: 42,
    padding: "0 12px",
    background: "var(--section-background)",
    fontSize: 14,
    fontWeight: 600,
    transition: theme.transitions.create("background-color", { duration: 150 }),
    "&.Mui-disabled": {
      opacity: 1,
      "& .MuiAccordionSummary-expandIconWrapper": { color: theme.palette.action.disabled },
    },
    "&:hover, &.Mui-focusVisible": { background: "#f0efff" },
    "&.Mui-focusVisible": { outline: "2px solid " + theme.palette.primary.main, outlineOffset: -2 },
  },
  "& .MuiAccordionSummary-content": {
    display: "flex",
    minWidth: 0,
    alignItems: "center",
    gap: 9,
    margin: 0,
    "& svg": { fontSize: 19, color: theme.palette.primary.main },
  },
  "& .MuiAccordionSummary-expandIconWrapper": { color: theme.palette.text.secondary },
  "& .MuiAccordionSummary-expandIconWrapper.Mui-expanded": { color: theme.palette.primary.main },
  "& .count": {
    background: "#eae8ff",
    color: "#5146bd",
    borderRadius: 10,
    paddingInline: 7,
    minWidth: 20,
    lineHeight: "20px",
    fontSize: 12,
    textAlign: "center",
    fontVariantNumeric: "tabular-nums",
  },
  "& .count.warnings": {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    marginLeft: "auto",
    marginRight: 6,
    background: "#fff0ce",
    color: "#915400",
    "& svg": { color: "inherit", fontSize: 15 },
  },
  "@media (prefers-reduced-motion: reduce)": {
    "& .MuiAccordionSummary-root, & .MuiAccordionSummary-expandIconWrapper": { transition: "none" },
  },
}));
