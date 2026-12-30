import { useState, type ChangeEvent, type Ref } from "react";
import { Button, IconButton, Menu, MenuItem, Tooltip } from "@mui/material";
import AccountBalanceOutlined from "@mui/icons-material/AccountBalanceOutlined";
import Add from "@mui/icons-material/Add";
import Delete from "@mui/icons-material/DeleteOutline";
import Star from "@mui/icons-material/StarRounded";
import StarOutline from "@mui/icons-material/StarBorderRounded";
import { BankAccounts, bankAccountKey, type RegisteredBankAccount } from "@open-accounting/ontology";
import { AccountCurrencies } from "./AccountCurrencies.js";
import { DetailTable, TableInput } from "./DetailTable.js";
import type { SectionHandle } from "./EvidenceSection.js";
import { validationText } from "./messages.js";

type Props = {
  accounts: RegisteredBankAccount[];
  onChange: (accounts: RegisteredBankAccount[]) => void;
  suggestedBankAccount?: string;
  published?: { number: string }[];
  disabled: boolean;
  submitted?: boolean;
  readOnly: boolean;
  sectionRef: Ref<SectionHandle>;
};

export function ContactBankAccounts({
  accounts, onChange, suggestedBankAccount, published, disabled, submitted, readOnly, sectionRef,
}: Props) {
  const [touched, touch] = useState<Set<string>>(new Set());
  const [created, setCreated] = useState<string>();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  if (readOnly && !accounts.length) return null;
  const remaining = new Map(published?.map(({ number }) => [bankAccountKey(number), number]));
  remaining.delete("");
  for (const account of accounts) remaining.delete(bankAccountKey(account.number));
  const issues = BankAccounts.safeParse(accounts).error?.issues;
  const suggested = suggestedBankAccount && bankAccountKey(suggestedBankAccount);
  const canAdd = !disabled && accounts.length < 100;
  const offerSource = suggested && !accounts.some((a) => bankAccountKey(a.number) === suggested);
  const showChoices = remaining.size > 0 || (accounts.length === 0 && !!offerSource);
  function add(number = "") {
    setAnchor(null);
    const id = crypto.randomUUID();
    setCreated(id);
    onChange([...accounts, { id, number }]);
  }
  function toggleDefault(id: string) {
    onChange(accounts.map(({ isDefault, ...a }) => (a.id === id && !isDefault ? { ...a, isDefault: true } : a)));
  }
  function change(index: number, patch: Partial<RegisteredBankAccount>) {
    const updated = { ...accounts[index], ...patch };
    if (!updated.currencies?.length) delete updated.currencies;
    onChange(accounts.map((account, i) => (index === i ? updated : account)));
  }
  const addButtons = (
    <>
      <Button
        type="button"
        size="small"
        fullWidth
        disabled={!canAdd}
        startIcon={<Add />}
        aria-haspopup={showChoices ? "menu" : undefined}
        onClick={(e) => showChoices ? setAnchor(e.currentTarget) : add()}
      >
        Přidat účet
      </Button>
      {anchor && (
        <Menu anchorEl={anchor} open onClose={() => setAnchor(null)}>
          <MenuItem onClick={() => add()}>Zadat ručně</MenuItem>
          {offerSource && (
            <MenuItem onClick={() => add(suggestedBankAccount)}>Z podkladu · {suggestedBankAccount}</MenuItem>
          )}
          {[...remaining].map(([key, number]) => key === suggested ? null : (
            <MenuItem key={key} onClick={() => add(number)}>{number}</MenuItem>
          ))}
        </Menu>
      )}
    </>
  );
  const suggestion = !showChoices && offerSource && (
    <Button
      type="button"
      size="small"
      className="suggestion"
      startIcon={<Add />}
      disabled={!canAdd}
      onClick={() => add(suggestedBankAccount)}
    >
      Přidat účet z podkladu · {suggestedBankAccount}
    </Button>
  );

  const rows = accounts.map(({ id, number, label, currencies, isDefault }, index) => {
    const issue = issues?.find((i) => i.path[0] === index)?.message;
    const error = submitted || touched.has(id) || issue === "duplicate-bank-account" ? issue : undefined;
    const accountNumber = {
      required: true,
      autoFocus: created === id,
      disabled: disabled || readOnly,
      value: number,
      onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(index, { number: e.target.value }),
      onBlur: () => touch((ids) => new Set(ids).add(id)),
    };
    const accountLabel = {
      disabled: disabled || readOnly,
      value: label ?? "",
      onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(index, { label: e.target.value || undefined }),
    };
    const currencyField = (
      <AccountCurrencies
        value={currencies ?? []}
        onChange={(codes) => change(index, { currencies: codes })}
        disabled={disabled || readOnly}
        index={index}
      />
    );
    const actions = readOnly ? (
      isDefault && <Star fontSize="small" titleAccess="Výchozí účet" color="primary" />
    ) : (
      <>
        <Tooltip title={isDefault ? "Zrušit výchozí účet" : "Nastavit jako výchozí účet"}>
          <IconButton
            type="button"
            size="small"
            aria-label={"Výchozí účet " + (number || index + 1)}
            aria-pressed={!!isDefault}
            color={isDefault ? "primary" : "default"}
            disabled={disabled}
            onClick={() => toggleDefault(id)}
          >
            {isDefault ? <Star fontSize="small" /> : <StarOutline fontSize="small" />}
          </IconButton>
        </Tooltip>
        <Tooltip title="Odebrat účet">
          <IconButton
            type="button"
            size="small"
            className="remove"
            aria-label={"Odebrat účet " + (number || index + 1)}
            disabled={disabled}
            onClick={() => onChange(accounts.filter((a) => a.id !== id))}
          >
            <Delete fontSize="small" />
          </IconButton>
        </Tooltip>
      </>
    );
    return (
      <tr key={id}>
        <td data-label="Číslo účtu / IBAN">
          <TableInput
            {...accountNumber}
            aria-label={"Číslo účtu / IBAN · účet " + (index + 1)}
            maxLength={64}
            message={validationText(error)}
          />
        </td>
        <td data-label="Název účtu">
          <TableInput {...accountLabel} aria-label={"Název účtu · účet " + (index + 1)} maxLength={64} />
        </td>
        <td data-label="Měny">{currencyField}</td>
        <td className="action">{actions}</td>
      </tr>
    );
  });

  return (
    <DetailTable
      sectionRef={sectionRef}
      title="Bankovní účty"
      icon={<AccountBalanceOutlined />}
      count={accounts.length}
      columns={[readOnly ? "Číslo účtu / IBAN" : "Číslo účtu / IBAN *", "Název účtu", "Měny"]}
      actions={readOnly ? 1 : 2}
      footer={!readOnly && <>{suggestion}{addButtons}</>}
    >
      {rows}
    </DetailTable>
  );
}
