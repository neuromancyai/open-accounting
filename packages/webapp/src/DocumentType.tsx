import type { Ref } from "react";
import { Autocomplete, Chip, type ChipProps } from "@mui/material";
import { styled } from "@mui/material/styles";
import Checked from "@mui/icons-material/CheckBoxRounded";
import Unchecked from "@mui/icons-material/CheckBoxOutlineBlankRounded";
import type { EvidenceKind } from "@open-accounting/ontology";
import { kinds } from "./documentForm.js";
import { documentIcons } from "./documentIcons.js";
import { ValidationField } from "./ValidationField.js";

const Option = styled("span")(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  flex: 1,
  gap: 10,
  minWidth: 0,
  fontSize: 14,
  "& > svg:first-child": { color: theme.palette.action.active, fontSize: 19 },
  "& > span": { overflow: "hidden", textOverflow: "ellipsis" },
  ".Mui-disabled & > svg:first-child": { color: "inherit" },
}));

export function DocumentTypeOption({ kind, selected }: { kind: EvidenceKind; selected?: boolean }) {
  const Icon = documentIcons[kind];
  return (
    <Option>
      <Icon />
      <span>{kinds[kind]}</span>
      {selected !== undefined && (selected
        ? <Checked color="primary" fontSize="small" sx={{ ml: "auto" }} />
        : <Unchecked fontSize="small" sx={{ ml: "auto", color: "action.disabled" }} />
      )}
    </Option>
  );
}

export function DocumentTypeChip({ kind, ...props }: { kind: EvidenceKind } & ChipProps) {
  const Icon = documentIcons[kind];
  return <Chip {...props} size="small" icon={<Icon />} label={kinds[kind]} />;
}

type MultiSelectProps<Kind extends EvidenceKind> = {
  options: readonly Kind[];
  value: Kind[];
  onChange: (value: Kind[]) => void;
  onBlur?: () => void;
  inputRef?: Ref<HTMLInputElement>;
  issue?: string;
};

export function DocumentTypeMultiSelect<Kind extends EvidenceKind>({
  options, value, onChange, onBlur, inputRef, issue,
}: MultiSelectProps<Kind>) {
  return (
    <Autocomplete
      multiple size="small" disableCloseOnSelect
      options={options} getOptionLabel={(kind) => kinds[kind]}
      value={value} onChange={(_, selected) => onChange(selected)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onBlur?.();
      }}
      openText="Vybrat typy dokladů" closeText="Zavřít" clearText="Odebrat všechny typy"
      noOptionsText="Žádný typ neodpovídá hledání"
      renderOption={({ key, ...props }, kind, { selected }) => (
        <li key={key} {...props}>
          <DocumentTypeOption kind={kind} selected={selected} />
        </li>
      )}
      renderValue={(selected, getItemProps) => selected.map((kind, index) => {
        const { key, ...props } = getItemProps({ index });
        return <DocumentTypeChip key={key} kind={kind} {...props} />;
      })}
      renderInput={(params) => (
        <ValidationField {...params} inputRef={inputRef} label="Typy dokladů" issue={issue} />
      )}
    />
  );
}
