import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useController, useForm } from "react-hook-form";
import { z } from "zod";
import { Alert, Button, Chip, DialogActions, DialogContent, DialogTitle, TableCell, Tooltip } from "@mui/material";
import { styled } from "@mui/material/styles";
import Add from "@mui/icons-material/Add";
import Star from "@mui/icons-material/StarRounded";
import { useOutletContext } from "react-router";
import { BankAccounts, type RegisteredBankAccount } from "@open-accounting/ontology";
import { AccountCurrencies } from "./AccountCurrencies.js";
import { Content, PageHeading, PageTitle } from "./layout.js";
import { LoaderButton } from "./LoaderButton.js";
import { errorText, validationText } from "./messages.js";
import { RegisterRow, RegisterTable } from "./RegisterTable.js";
import { DefaultCheckbox, DeleteCell, SettingsDialog, SettingsPanel } from "./SettingsRegister.js";
import { actions, api, useAppDispatch } from "./state.js";
import { ValidationField } from "./ValidationField.js";
import type { Context } from "./Workspace.js";

const columns = [
  ["number", "Číslo účtu / IBAN", "55%"],
  ["currencies", "Měny", "auto"],
] as const;

const AccountsPanel = styled(SettingsPanel)({
  "& .account, & .currencies": { display: "flex", alignItems: "center", gap: 6 },
  "& .account strong": { whiteSpace: "normal", overflowWrap: "anywhere" },
  "& .account svg": { fontSize: 18 },
  "& .currencies": { flexWrap: "wrap" },
  "@container (max-width: 480px)": {
    "& thead th, & tbody td:not(.empty)": { paddingInline: 5 },
    "& thead th:first-child, & tbody td:first-child": { paddingLeft: 12 },
    "& .currencies": { gap: 4 },
  },
});

type DialogState = { original?: RegisteredBankAccount; deleting?: boolean };

export function BankAccountSettings() {
  const { workspace: { documents: { bankAccounts = [] } } } = useOutletContext<Context>();
  const [dialog, open] = useState<DialogState>();
  return (
    <Content>
      <PageHeading>
        <PageTitle>Bankovní účty</PageTitle>
        <Button variant="contained" startIcon={<Add />} disabled={bankAccounts.length >= 100} onClick={() => open({})}>
          Přidat účet
        </Button>
      </PageHeading>
      <AccountsPanel variant="outlined">
        <RegisterTable label="Bankovní účty" columns={columns} minWidth={0} actionWidth={52}
          empty={bankAccounts.length ? undefined : "Žádné bankovní účty"}>
          {bankAccounts.map((account) => (
            <RegisterRow key={account.id} onOpen={() => open({ original: account })} aria-label={"Upravit účet " + account.number}>
              <TableCell>
                <div className="account">
                  <strong>{account.number}</strong>
                  {account.isDefault && (
                    <Tooltip title="Výchozí účet" arrow><Star color="primary" titleAccess="Výchozí účet" /></Tooltip>
                  )}
                </div>
                {account.label && <small className="truncate" title={account.label}>{account.label}</small>}
              </TableCell>
              <TableCell>
                <div className="currencies">
                  {account.currencies?.map((code) => <Chip key={code} label={code} />) ?? "—"}
                </div>
              </TableCell>
              <DeleteCell title="Odstranit účet" item={account.number} onClick={() => open({ original: account, deleting: true })} />
            </RegisterRow>
          ))}
        </RegisterTable>
      </AccountsPanel>
      {dialog && <AccountDialog {...dialog} accounts={bankAccounts} close={() => open(undefined)} />}
    </Content>
  );
}

function AccountDialog({ accounts, original, deleting, close }: DialogState & {
  accounts: RegisteredBankAccount[];
  close: () => void;
}) {
  const { scope } = useOutletContext<Context>();
  const [update, { isLoading, error }] = api.useUpdateDocumentsMutation();
  const dispatch = useAppDispatch();
  const [initial] = useState(() => ({
    id: original?.id ?? crypto.randomUUID(), number: original?.number ?? "", label: original?.label ?? "",
    currencies: original?.currencies ?? [], isDefault: !!original?.isDefault,
  }));
  const { control, register, handleSubmit, formState: { errors, isDirty } } =
    useForm<RegisteredBankAccount, unknown, RegisteredBankAccount[]>({
      defaultValues: initial,
      mode: "onTouched",
      resolver: zodResolver(z.transform((input: RegisteredBankAccount, ctx) => {
        const account = {
          ...input,
          label: input.label?.trim() || undefined,
          currencies: input.currencies?.length ? input.currencies : undefined,
          isDefault: input.isDefault || undefined,
        };
        const proposed = accounts.map((row) => {
          if (row.id === account.id) return account;
          return account.isDefault && row.isDefault ? { ...row, isDefault: undefined } : row;
        });
        if (!original) proposed.push(account);
        const result = BankAccounts.safeParse(proposed);
        if (result.success) return result.data;
        // A duplicate may be reported against a later row, but the edited number is the one to correct.
        for (const { message, path } of result.error.issues) {
          ctx.addIssue({ code: "custom", path: [path[1] ?? "root"], message });
        }
        return z.NEVER;
      })),
    });
  const { ref: numberRef, ...number } = register("number");
  const { ref: labelRef, ...label } = register("label");
  const { field: currencies } = useController({ control, name: "currencies" });
  const { field: favorite } = useController({ control, name: "isDefault" });

  async function save(bankAccounts: RegisteredBankAccount[]) {
    if (isLoading) return;
    const { data } = await update({ scope, data: { bankAccounts } });
    if (!data) return;
    dispatch(api.util.upsertQueryEntries([{ endpointName: "workspace", arg: scope, value: data }]));
    dispatch(actions.notify(deleting ? "Bankovní účet byl odstraněn." : "Bankovní účet byl uložen."));
    close();
  }
  return (
    <SettingsDialog open maxWidth="sm" onClose={isLoading ? undefined : close} aria-labelledby="account-title">
      <DialogTitle id="account-title">
        {deleting ? "Odstranit bankovní účet?" : original ? "Upravit bankovní účet" : "Nový bankovní účet"}
      </DialogTitle>
      <DialogContent>
        <form id="bank-account-form" noValidate onSubmit={deleting ? (event) => {
          event.preventDefault();
          void save(accounts.filter((row) => row.id !== original?.id));
        } : handleSubmit(save)}>
          {deleting ? (
            <div>Odstraníte účet „{original?.number}“. Údaje na uložených dokladech zůstanou beze změny.</div>
          ) : (
            <>
              <ValidationField {...number} inputRef={numberRef} issue={errors.number?.message}
                label="Číslo účtu / IBAN" autoFocus required slotProps={{ htmlInput: { maxLength: 64 } }} />
              <ValidationField {...label} inputRef={labelRef} issue={errors.label?.message}
                label="Název účtu" slotProps={{ htmlInput: { maxLength: 64 } }} />
              <AccountCurrencies value={currencies.value ?? []} onChange={currencies.onChange}
                onBlur={currencies.onBlur} issue={errors.currencies?.message} />
              <DefaultCheckbox label="Výchozí účet" checked={!!favorite.value} onChange={favorite.onChange} />
            </>
          )}
          {errors.root && <Alert severity="error">{validationText(errors.root.message)}</Alert>}
          {error && <Alert severity="error">{errorText(error)}</Alert>}
        </form>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={isLoading}>Zrušit</Button>
        <LoaderButton form="bank-account-form" loading={isLoading} color={deleting ? "error" : "primary"}
          disabled={!deleting && !!original && !isDirty}>
          {deleting ? "Odstranit" : original ? "Uložit změny" : "Přidat"}
        </LoaderButton>
      </DialogActions>
    </SettingsDialog>
  );
}
