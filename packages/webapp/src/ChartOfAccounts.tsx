import { useMemo, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import {
  Alert, Button, DialogActions, DialogContent, DialogTitle, InputAdornment, TableCell, TextField, useMediaQuery,
} from "@mui/material";
import Add from "@mui/icons-material/Add";
import Search from "@mui/icons-material/SearchRounded";
import { useOutletContext } from "react-router";
import type { LedgerAccountChange } from "@open-accounting/cloud";
import {
  ledgerAccountDeletionBlock, LedgerAccountInput, LedgerAccountType, ledgerAccountTypeLabels,
  postedLedgerAccountCodes, syntheticAccountCode, type LedgerAccount,
} from "@open-accounting/ontology";
import { Content, PageHeading, PageTitle, Tools } from "./layout.js";
import { LoaderButton } from "./LoaderButton.js";
import { errorText } from "./messages.js";
import { RegisterRow, RegisterTable, type RegisterSort } from "./RegisterTable.js";
import { DeleteCell, SettingsDialog, SettingsPanel } from "./SettingsRegister.js";
import { actions, api, useAppDispatch } from "./state.js";
import { tableHeaderBackground } from "./theme.js";
import { ValidationField } from "./ValidationField.js";
import type { Context } from "./Workspace.js";

const columns = [
  ["code", "Číslo účtu", 116],
  ["name", "Název účtu", "auto"],
  ["type", "Typ účtu", 164],
] as const;
type Sort = RegisterSort<typeof columns[number][0]>;
type DialogState = { original?: LedgerAccount; deleting?: boolean };
const deletionReasons = {
  automatic: "Účet se používá pro DPH, zaokrouhlení nebo úhrady",
  preset: "Nejdřív nahraďte tento účet v předkontacích",
  journal: "Na tomto účtu už jsou zápisy v účetním deníku",
  analytical: "K tomuto účtu existují analytické účty",
};
const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function ChartOfAccounts() {
  const { workspace: { documents: { chartOfAccounts = [] } } } = useOutletContext<Context>();
  const [dialog, open] = useState<DialogState>();
  const [query, search] = useState("");
  const [sort, setSort] = useState<Sort>({ key: "code", direction: "asc" });
  const narrow = useMediaQuery("(max-width: 560px)");
  const term = normalize(query.trim());
  const value = (row: LedgerAccount) => sort.key === "type" ? ledgerAccountTypeLabels[row.type] : row[sort.key];
  const rows = chartOfAccounts
    .filter(({ code, name }) => normalize(code + " " + name).includes(term))
    .sort((a, b) => value(a).localeCompare(value(b), "cs") * (sort.direction === "asc" ? 1 : -1));

  return (
    <Content>
      <PageHeading>
        <PageTitle>Účtový rozvrh</PageTitle>
        <Button variant="contained" startIcon={<Add />} onClick={() => open({})}>Přidat účet</Button>
      </PageHeading>
      <SettingsPanel variant="outlined" sx={{ "& tbody td:not(.empty)": { height: 42, py: 0.5 } }}>
        <Tools sx={{ bgcolor: tableHeaderBackground }}>
          <TextField fullWidth type="search" placeholder="Hledat číslo nebo název účtu…"
            value={query} onChange={(event) => search(event.target.value)}
            slotProps={{
              htmlInput: { "aria-label": "Hledat číslo nebo název účtu" },
              input: { startAdornment: (
                <InputAdornment position="start" disablePointerEvents>
                  <Search fontSize="small" color="action" />
                </InputAdornment>
              ) },
            }}
          />
        </Tools>
        <RegisterTable label="Účtový rozvrh" columns={narrow ? columns.slice(0, 2) : columns} minWidth={290}
          actionWidth={52} sort={sort} onSort={setSort}
          empty={rows.length ? undefined : term ? "Žádná shoda" : "Žádné účty"}>
          {rows.map((account) => (
            <RegisterRow key={account.code} onOpen={() => open({ original: account })}
              aria-label={"Upravit účet " + account.code + " " + account.name}>
              <TableCell><strong>{account.code}</strong></TableCell>
              <TableCell>
                <span className="truncate" title={account.name}>{account.name}</span>
                {narrow && <small>{ledgerAccountTypeLabels[account.type]}</small>}
              </TableCell>
              {!narrow && <TableCell>{ledgerAccountTypeLabels[account.type]}</TableCell>}
              <DeleteCell title="Odstranit účet" item={account.code} onClick={() => open({ original: account, deleting: true })} />
            </RegisterRow>
          ))}
        </RegisterTable>
      </SettingsPanel>
      {dialog && <AccountDialog {...dialog} accounts={chartOfAccounts} close={() => open(undefined)} />}
    </Content>
  );
}

function AccountDialog({ accounts, original, deleting, close }: DialogState & {
  accounts: readonly LedgerAccount[];
  close: () => void;
}) {
  const { scope, workspace: { book, documents: { postingPresets, postingDefaults } } } = useOutletContext<Context>();
  const block = useMemo(() => deleting && original
    ? ledgerAccountDeletionBlock(original.code, accounts, postingPresets,
        postedLedgerAccountCodes([...book.invoices, ...book.receipts]), postingDefaults)
    : undefined, [deleting, original, accounts, postingPresets, book, postingDefaults]);
  const [update, { isLoading, error }] = api.useUpdateLedgerAccountMutation();
  const dispatch = useAppDispatch();
  const { register, watch, getFieldState, setValue, resetField, handleSubmit, formState: { isDirty, errors } } =
    useForm<LedgerAccountInput>({
      mode: "onTouched",
      defaultValues: { code: original?.code ?? "", name: original?.name ?? "", type: original?.type },
      resolver: zodResolver(LedgerAccountInput.extend({
        code: LedgerAccountInput.shape.code.refine(
          (code) => !!original || !accounts.some((row) => row.code === code),
          "duplicate-ledger-account",
        ),
      })),
    });
  const { ref: codeRef, ...code } = register("code", {
    onBlur: (event) => {
      if (original || getFieldState("type").isDirty) return;
      const prefix = syntheticAccountCode(event.target.value.trim());
      const match = prefix.length === 3 && accounts.find((row) => syntheticAccountCode(row.code) === prefix);
      if (match) setValue("type", match.type, { shouldValidate: true });
      else if (watch("type")) resetField("type");
    },
  });
  const { ref: nameRef, ...name } = register("name");
  const { ref: typeRef, ...type } = register("type");
  async function save(change: LedgerAccountChange) {
    if (isLoading || block) return;
    const result = await update({ scope, change });
    if (!result.data) return;
    dispatch(actions.notify(deleting ? "Účet byl odstraněn." : "Účet byl uložen."));
    close();
  }
  return (
    <SettingsDialog open maxWidth="xs" onClose={isLoading ? undefined : close} aria-labelledby="ledger-account-title">
      <DialogTitle id="ledger-account-title">
        {deleting ? "Odstranit účet?" : original ? "Upravit účet" : "Nový účet"}
      </DialogTitle>
      <DialogContent>
        <form id="ledger-account-form" noValidate onSubmit={deleting && original ? (event) => {
          event.preventDefault();
          void save({ type: "delete", code: original.code, revision: original.revision });
        } : handleSubmit((data) => save(original
          ? { type: "update", data, revision: original.revision }
          : { type: "create", data }))}>
          {deleting && original ? (
            <>
              <div>Účet <strong>{original.code} · {original.name}</strong> {block ? "nelze odstranit." : "odstraníte z účtového rozvrhu."}</div>
              {block && <Alert severity="warning">{deletionReasons[block]}</Alert>}
            </>
          ) : (
            <>
              <ValidationField {...code} inputRef={codeRef} label="Číslo účtu" required autoFocus={!original}
                disabled={!!original} issue={errors.code?.message} slotProps={{ htmlInput: { inputMode: "numeric", maxLength: 6 } }} />
              <ValidationField {...name} inputRef={nameRef} label="Název účtu" required autoFocus={!!original}
                issue={errors.name?.message} slotProps={{ htmlInput: { maxLength: 100 } }} />
              <ValidationField {...type} inputRef={typeRef} value={watch("type") ?? ""} label="Typ účtu" select required
                issue={errors.type?.message} slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
                <option value="" disabled>Vyberte typ účtu</option>
                {LedgerAccountType.options.map((id) => <option key={id} value={id}>{ledgerAccountTypeLabels[id]}</option>)}
              </ValidationField>
            </>
          )}
          {error && <Alert severity="error">{errorText(error)}</Alert>}
        </form>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={isLoading}>Zrušit</Button>
        <LoaderButton form="ledger-account-form" loading={isLoading} color={deleting ? "error" : "primary"}
          disabled={deleting ? !!block : !!original && !isDirty}>
          {deleting ? "Odstranit" : original ? "Uložit změny" : "Přidat"}
        </LoaderButton>
      </DialogActions>
    </SettingsDialog>
  );
}
