import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { styled } from "@mui/material/styles";

const stamp = new Intl.DateTimeFormat("cs-CZ", {
  day: "numeric",
  month: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function TimelineTime({ value }: { value: number }) {
  const date = new Date(value);
  return (
    <time dateTime={date.toISOString()} title={date.toLocaleString("cs-CZ")}>
      {stamp.format(date)}
    </time>
  );
}

export function TimelineItem({ marker, children, ...props }: ComponentPropsWithoutRef<"li"> & { marker?: ReactNode }) {
  return (
    <li {...props}>
      <span className="marker" aria-hidden>
        {marker}
      </span>
      {children}
    </li>
  );
}

export const Timeline = styled("ol")(({ theme }) => ({
  "--rail-width": "16px",
  "--marker-center": "11px",
  "--item-gap": "18px",
  "--connector": "#d9d6f8",
  margin: 0,
  padding: 0,
  listStyle: "none",
  "& > li": {
    display: "grid",
    gridTemplateColumns: "var(--rail-width) minmax(0, 1fr)",
    columnGap: 12,
    position: "relative",
    alignItems: "start",
    overflowWrap: "anywhere",
  },
  // Keep the gap outside the row so the midpoint tracks a card of any height.
  "& > li[data-card]": { "--marker-center": "50%", "--item-gap": "24px" },
  "& > li:not(:last-child)": { marginBottom: "var(--item-gap)" },
  "& > li:not(:only-child)::before": {
    content: '""',
    position: "absolute",
    left: "calc(var(--rail-width) / 2 - 1px)",
    top: 0,
    bottom: "calc(-1 * var(--item-gap))",
    width: 2,
    background: "var(--connector)",
  },
  "& > li:first-child::before": { top: "var(--marker-center)" },
  "& > li:last-child::before": { bottom: "calc(100% - var(--marker-center))" },
  "& > li > .marker": { position: "relative", justifySelf: "center", display: "grid" },
  "& > li > .marker:empty": {
    width: 10,
    height: 10,
    marginTop: "calc(var(--marker-center) - 5px)",
    borderRadius: "50%",
    background: theme.palette.primary.main,
    boxShadow: "0 0 0 3px #efedff",
  },
  "& > li[data-card] > .marker": { alignSelf: "center", marginTop: 0 },
  "& time": { fontSize: 12, fontVariantNumeric: "tabular-nums", color: theme.palette.text.secondary },
  "@media(max-width:600px)": { "& > li": { columnGap: 8 } },
}));

export const TimelineSection = styled("section")(({ theme }) => ({
  containerType: "inline-size",
  fontSize: 14,
  lineHeight: "22px",
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
  gap: 22,
  "&& > h2": { margin: "20px 0 0", fontSize: 18, letterSpacing: "normal" },
  "& .event": { display: "grid", gridTemplateColumns: "136px 18px minmax(0, 1fr)", columnGap: 8, minHeight: "2lh" },
  "& .event svg": { fontSize: 18, marginTop: 2, color: theme.palette.primary.main },
  "& .event a": { fontSize: 13, textDecoration: "none" },
  "& .event a:hover": { textDecoration: "underline" },
  "& .details": { fontSize: 13, color: theme.palette.text.secondary, overflowWrap: "anywhere", whiteSpace: "pre-wrap" },
  "@container (max-width: 520px)": {
    "& .event": { gridTemplateColumns: "18px minmax(0, 1fr)" },
    "& .event time": { gridColumn: "1 / -1" },
  },
}));
