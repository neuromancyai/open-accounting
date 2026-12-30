import { useId, type ComponentPropsWithRef, type ReactNode, type Ref } from "react";
import { Tooltip } from "@mui/material";
import { styled } from "@mui/material/styles";
import ErrorIcon from "@mui/icons-material/ErrorOutlineRounded";
import { EvidenceSection, type SectionHandle } from "./EvidenceSection.js";
import { border, theme } from "./theme.js";

type Props = {
  title: string;
  icon: ReactNode;
  count: number;
  warnings?: number;
  defaultExpanded?: boolean;
  columns: readonly string[];
  actions: 0 | 1 | 2;
  sectionRef: Ref<SectionHandle>;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
};

export function DetailTable({ title, icon, count, warnings, defaultExpanded, columns, actions, sectionRef, footer, children, className }: Props) {
  return (
    <EvidenceSection
      ref={sectionRef}
      title={title}
      count={count}
      warnings={warnings}
      icon={icon}
      defaultExpanded={defaultExpanded}
      disablePadding
    >
      <Lines className={className} data-actions={actions}>
        {count > 0 && (
          <div className="items">
            <table aria-label={title}>
              <thead>
                <tr>
                  {columns.map((label) => <th key={label} scope="col">{label}</th>)}
                  {actions > 0 && <th className="action" scope="col" aria-label="Akce" />}
                </tr>
              </thead>
              <tbody>{children}</tbody>
            </table>
          </div>
        )}
        {footer && <div className="inline add-line">{footer}</div>}
      </Lines>
    </EvidenceSection>
  );
}

type InputProps = ComponentPropsWithRef<"input"> & { message?: string };

export function TableInput({ message, children, ...input }: InputProps) {
  const errorId = useId();
  return (
    <span className="line-field">
      <input {...input} aria-invalid={!!message} aria-describedby={message ? errorId : undefined} />
      {children}
      {message && (
        <Tooltip title={message} arrow placement="top" enterTouchDelay={0}>
          <span className="line-error" role="alert" id={errorId} tabIndex={0}>
            <ErrorIcon fontSize="small" />
            <span>{message}</span>
          </span>
        </Tooltip>
      )}
    </span>
  );
}

const Lines = styled("div")({
  minWidth: 0,
  "--actions": "46px",
  '&[data-actions="2"]': { "--actions": "78px" },
  '&[data-actions="0"]': { "--actions": "0px" },
  "& .add-line": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "4px 10px",
    justifyContent: "flex-end",
    padding: "6px 12px",
    background: "var(--section-background)",
  },
  "& .items + .add-line": { borderTop: border },
  "@media(max-width:480px)": {
    "& .add-line .MuiButton-root": { width: "100%" },
  },
  "& .items": {
    overflow: "auto",
    isolation: "isolate",
    boxSizing: "border-box",
    "& *": { boxSizing: "border-box" },
    maxHeight: 395,
    scrollPaddingTop: 40,
    scrollbarWidth: "thin",
    scrollbarColor: "#bec5d6 var(--section-background)",
  },
  "& table": { width: "100%", tableLayout: "fixed", borderSpacing: 0, fontSize: 13, fontVariantNumeric: "tabular-nums" },
  "& .action": { width: "var(--actions)", textAlign: "center", whiteSpace: "nowrap" },
  "& .action button": {
    color: theme.palette.text.secondary,
    "&:hover": { color: theme.palette.error.main, background: "#fff1f1" },
    '&[aria-pressed]:hover, &[aria-pressed="true"]': { color: theme.palette.primary.main, background: "transparent" },
  },
  "& th": {
    textAlign: "left",
    padding: "7px 10px",
    color: theme.palette.text.secondary,
    background: "var(--section-background)",
    borderBottom: border,
    position: "sticky",
    top: 0,
    zIndex: 1,
    fontSize: 12,
    fontWeight: 600,
  },
  "& th:first-of-type": { paddingLeft: 19 },
  "& td": { padding: "3px", verticalAlign: "top" },
  "& td.action": { paddingTop: 6 },
  "@media(min-width:741px)": {
    "& td:first-of-type": { paddingLeft: 12 },
    "& td:last-of-type": { paddingRight: 12 },
    "& tbody tr:first-of-type td": { paddingTop: 8 },
    "& tbody tr:last-of-type td": { paddingBottom: 8 },
    "& tbody tr:hover, & tbody tr:focus-within": { background: "#fafbfe" },
  },
  "& .line-field": {
    display: "block",
    position: "relative",
    '& input[aria-invalid="true"]': { paddingRight: 32 },
    "& button, & .line-error": { position: "absolute", right: 1, top: "50%", transform: "translateY(-50%)" },
  },
  "& .line-error": {
    display: "grid",
    placeItems: "center",
    width: 30,
    height: 30,
    borderRadius: "50%",
    color: theme.palette.error.main,
    cursor: "help",
    "&:hover, &:focus-visible": { background: "#fff1f1" },
    "&:focus-visible": { outline: "2px solid currentColor" },
    "& > span": { position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" },
  },
  "& :where(.line-field) > input": {
    width: "100%",
    padding: "8px 6px",
    borderRadius: 5,
    border: "1px solid #e8ebf3",
    color: "inherit",
    font: "inherit",
    textOverflow: "ellipsis",
    background: "transparent",
    "&:disabled": { borderColor: "transparent" },
    "&:enabled:hover": { borderColor: "#a6acc5" },
    "&:focus": { outline: "2px solid " + theme.palette.primary.main, outlineOffset: -2 },
    '&[aria-invalid="true"], &[aria-invalid="true"]:hover': {
      outlineColor: theme.palette.error.main,
      borderColor: theme.palette.error.main,
    },
  },
  "@media(max-width:740px)": {
    "& .items": { maxHeight: "55dvh", scrollPaddingTop: 8 },
    "& table, & tbody": { display: "block" },
    "& thead": { display: "none" },
    "& tr": {
      display: "grid",
      position: "relative",
      gridTemplateColumns: "minmax(0, 1fr)",
      gap: 8,
      background: "var(--section-background)",
      padding: 12,
      "& + tr": { borderTop: border },
    },
    "& td": { padding: 0 },
    "& td[data-label]::before": {
      content: "attr(data-label)",
      display: "block",
      color: theme.palette.text.secondary,
      fontSize: 12,
      marginBottom: 3,
    },
    "& td:first-of-type": { gridColumn: "1/-1", paddingRight: "max(0px, var(--actions) - 12px)" },
    "& td.action": { position: "absolute", right: 7, top: 31, paddingTop: 0 },
    "& :where(.line-field) > input": { background: "#fff", border: border },
  },
});
