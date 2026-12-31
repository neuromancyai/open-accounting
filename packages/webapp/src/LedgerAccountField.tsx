import type { Ref } from "react";
import Autocomplete, { createFilterOptions } from "@mui/material/Autocomplete";
import type { LedgerAccount } from "@open-accounting/ontology";
import { ValidationField } from "./ValidationField.js";

const filterAccounts = createFilterOptions<LedgerAccount>({
  stringify: ({ code, name }) => code + " " + name,
  trim: true,
});

type Props = {
  accounts: readonly LedgerAccount[];
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  inputRef: Ref<HTMLInputElement>;
  issue?: string;
  fallback?: string;
};

export function LedgerAccountField({ accounts, label, name, value, onChange, onBlur, inputRef, issue, fallback }: Props) {
  const selected = accounts.find((account) => account.code === value.trim());
  const inherited = fallback && !value ? accounts.find((account) => account.code === fallback) : undefined;
  return (
    <Autocomplete
      size="small"
      options={accounts}
      filterOptions={filterAccounts}
      getOptionLabel={(account) => account.code}
      value={selected ?? null}
      inputValue={value}
      clearOnBlur={false}
      onInputChange={(_, text, reason) => {
        if (reason === "input") onChange(text);
      }}
      onChange={(_, account) => onChange(account?.code ?? "")}
      onBlur={onBlur}
      openText="Vybrat účet" closeText="Zavřít" clearText="Vymazat účet"
      noOptionsText="Žádný účet neodpovídá hledání"
      renderOption={({ key, ...props }, account) => (
        <li key={key} {...props}>
          <strong>{account.code}</strong>
          <span style={{ marginLeft: 10, overflowWrap: "anywhere" }}>{account.name}</span>
        </li>
      )}
      renderInput={(params) => (
        <ValidationField {...params} name={name} inputRef={inputRef} label={label}
          required={fallback === undefined} placeholder={inherited?.code} issue={issue}
          helperText={(selected ?? inherited)?.name}
          slotProps={{ inputLabel: { ...params.InputLabelProps, shrink: true } }} />
      )}
    />
  );
}
