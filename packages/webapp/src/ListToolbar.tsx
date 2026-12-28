import type { ReactNode } from "react";
import { Select } from "@mui/material";
import { styled } from "@mui/material/styles";
import Expand from "@mui/icons-material/KeyboardArrowDownRounded";
import { border } from "./theme.js";

export const ListToolbar = styled("div")({
  containerType: "inline-size",
  display: "flex",
  flexWrap: "wrap",
  justifyContent: "space-between",
  alignItems: "center",
  background: "#fafbfe",
  borderBottom: border,
});

export const ListStates = styled("div")({
  display: "flex",
  paddingInline: 12,
  "& > .MuiButton-root[aria-pressed]": {
    height: 54,
    gap: 8,
    borderRadius: 0,
    fontSize: 14,
    color: "#5c6881",
    paddingInline: 13,
    whiteSpace: "nowrap",
  },
  "& > .MuiButton-root > span:first-child": {
    fontSize: 12,
    lineHeight: "20px",
    minWidth: 21,
    paddingInline: 6,
    borderRadius: 14,
    background: "#e9edf5",
    fontVariantNumeric: "tabular-nums",
  },
  '& > .MuiButton-root[aria-pressed="true"]': {
    color: "#493ec2",
    boxShadow: "inset 0 -2px #5549d6",
    "& > span:first-child": { background: "#e9e6ff" },
  },
  "@container (max-width: 720px)": {
    width: "100%",
    padding: 0,
    "& > .MuiButton-root[aria-pressed]": { height: 46, fontSize: 13, paddingInline: 3, flex: "1 0 auto", gap: 5 },
  },
  "@container (max-width: 355px)": {
    "& > .MuiButton-root[aria-pressed]": { fontSize: 12, gap: 3 },
    "& > .MuiButton-root > span:first-child": { fontSize: 11, minWidth: 18, paddingInline: 4 },
  },
});

export const ListTools = styled("div")({
  display: "flex",
  alignItems: "center",
  gap: 4,
  minWidth: 0,
  padding: "5px 12px 5px 0",
  "@container (max-width: 720px)": { width: "100%", borderTop: border, padding: "5px 9px" },
});

const Filter = styled(Select)({
  minWidth: 0,
  maxWidth: 175,
  "&:only-child": { maxWidth: 290 },
  fontSize: 14,
  fontWeight: 550,
  color: "#53617c",
  borderRadius: 8,
  "& .MuiSelect-icon": { color: "inherit", fontSize: 18, right: 10 },
  "&& .MuiSelect-select.MuiInputBase-input": {
    padding: "9px 33px 9px 10px",
    lineHeight: "20px",
    minHeight: 20,
    borderRadius: 8,
  },
  "&:hover, &.Mui-focused": { background: "#f0f2f8" },
  "& .MuiSelect-select:focus-visible": { outline: "2px solid #5549d6" },
  '&[data-selected="true"]': { background: "#eeedff", color: "#4c41bf" },
  "@container (max-width: 720px)": {
    "&, &:only-child": { flex: 1, maxWidth: "none", fontSize: 13 },
  },
});

type FilterProps = {
  name: string;
  label: string;
  caption?: string;
  children: ReactNode;
} & (
  | { multiple?: false; value: string; onChange: (value: string) => void }
  | { multiple: true; value: string[]; onChange: (value: string[]) => void }
);

export function ListFilter(props: FilterProps) {
  const { name, label, caption, value, multiple, children } = props;
  return (
    <Filter
      name={name}
      variant="standard"
      disableUnderline
      displayEmpty
      multiple={multiple}
      data-selected={value.length > 0}
      value={value}
      renderValue={() => caption ?? label}
      IconComponent={Expand}
      SelectDisplayProps={{ "aria-label": label, "aria-labelledby": undefined, title: caption ?? label }}
      MenuProps={{
        anchorOrigin: { vertical: "bottom", horizontal: "right" },
        transformOrigin: { vertical: "top", horizontal: "right" },
        slotProps: {
          list: { "aria-label": label },
          paper: {
            sx: {
              mt: 0.75,
              maxHeight: "min(540px, 72dvh)",
              border,
              borderRadius: "12px",
              boxShadow: "0 6px 24px #1720441a",
              "& .MuiMenu-list": { p: 0.5 },
              "& .MuiMenuItem-root": {
                minHeight: 38,
                gap: 1.25,
                px: 1.5,
                fontSize: 14,
                borderRadius: "7px",
                whiteSpace: "normal",
                overflowWrap: "anywhere",
              },
              "& .MuiMenuItem-root.Mui-selected": { color: "#4c41bf" },
            },
          },
        },
      }}
      onChange={({ target }) => {
        if (props.multiple) {
          const values = Array.isArray(target.value) ? target.value : String(target.value).split(",");
          props.onChange(values.includes("") ? [] : values);
        } else if (typeof target.value === "string") props.onChange(target.value);
      }}
    >
      {children}
    </Filter>
  );
}
