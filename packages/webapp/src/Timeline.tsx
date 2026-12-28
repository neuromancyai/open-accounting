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
  // Row padding is part of the connector length, including when event details wrap.
  "& > li:not(:last-child)": { paddingBottom: 18 },
  "& > li:not(:last-child)::before": {
    content: '""',
    position: "absolute",
    left: "calc(var(--rail-width) / 2 - 1px)",
    top: "var(--marker-center)",
    height: "100%",
    width: 2,
    background: "var(--connector)",
  },
  "& > li > .marker": { position: "relative", justifySelf: "center", display: "grid" },
  "& > li > .marker:empty": {
    width: 10,
    height: 10,
    marginTop: "calc(var(--marker-center) - 5px)",
    borderRadius: "50%",
    background: theme.palette.primary.main,
    boxShadow: "0 0 0 3px #efedff",
  },
  "& time": { fontSize: 12, fontVariantNumeric: "tabular-nums", color: theme.palette.text.secondary },
  "@media(max-width:600px)": { "& > li": { columnGap: 8 } },
}));
