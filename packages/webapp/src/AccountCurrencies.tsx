import { Autocomplete, Checkbox, createFilterOptions, TextField } from "@mui/material";
import { ValidationField } from "./ValidationField.js";

const currencyNames = new Intl.DisplayNames("cs", { type: "currency" });
const currencyCodes = [...new Set(["CZK", "EUR", "USD", "GBP", "PLN", "CHF", ...Intl.supportedValuesOf("currency")])];
const filterCurrencies = createFilterOptions<string>({ stringify: (code) => code + " " + currencyNames.of(code) });

export function AccountCurrencies({ value, onChange, disabled, index, onBlur, issue }: {
  value: string[];
  onChange: (codes: string[]) => void;
  disabled?: boolean;
  index?: number;
  onBlur?: () => void;
  issue?: string;
}) {
  return (
    <Autocomplete
      multiple
      size="small"
      disableCloseOnSelect
      disabled={disabled}
      onBlur={onBlur}
      options={currencyCodes}
      filterOptions={filterCurrencies}
      value={value}
      onChange={(_, codes) => onChange([...codes].sort())}
      openText="Vybrat měny"
      closeText="Zavřít"
      clearText="Odebrat všechny měny"
      noOptionsText="Žádná měna neodpovídá hledání"
      slotProps={{ popper: { sx: { minWidth: "min(280px, 92vw)" } } }}
      sx={index !== undefined ? {
        "& .MuiOutlinedInput-root": { minHeight: 36, borderRadius: "5px", fontSize: 13, py: "2px" },
        "& .MuiOutlinedInput-notchedOutline": { borderColor: "#e8ebf3" },
        "& .MuiChip-root": { fontSize: 12 },
      } : undefined}
      renderOption={({ key, ...props }, code, { selected }) => (
        <li key={key} {...props}>
          <Checkbox checked={selected} size="small" tabIndex={-1} disableRipple sx={{ p: 0, mr: 1 }} />
          {code} · {currencyNames.of(code)}
        </li>
      )}
      renderInput={(params) => index === undefined ? (
        <ValidationField {...params} label="Měny" issue={issue} />
      ) : (
        <TextField
          {...params}
          placeholder={!value.length ? "Neuvedeno" : undefined}
          slotProps={{ htmlInput: { ...params.inputProps, "aria-label": "Měny · účet " + (index + 1) } }}
        />
      )}
    />
  );
}
