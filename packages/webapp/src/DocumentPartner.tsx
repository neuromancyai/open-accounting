import { useState, type ReactNode } from "react";
import { Autocomplete, TextField } from "@mui/material";
import { useOutletContext } from "react-router";
import { bankAccountKey, type Contact, type Party, type RegisteredBankAccount } from "@open-accounting/ontology";
import { PartnerFields } from "./Contacts.js";
import type { ContactEditorRequest } from "./ContactPage.js";
import type { Context } from "./Workspace.js";

type Props = {
  received: boolean;
  invoice?: {
    fields: ReactNode;
    requireDic: boolean;
    onContact: (contact?: Contact) => void;
  };
  initial?: Party;
  fromEvidence: boolean;
  suggestedAccount?: string;
  onEdit: () => void;
  openContact: (request: ContactEditorRequest) => void;
};

export function DocumentPartner({ received, invoice, initial, fromEvidence, suggestedAccount, onEdit, openContact }: Props) {
  const { workspace: { contacts, documents } } = useOutletContext<Context>();
  const [partner, setPartner] = useState(initial);
  const contact = contacts.find((c) => c.id === partner?.contactId);
  const accounts = (received ? contact?.bankAccounts : documents.bankAccounts) ?? [];
  // An absent account on a received source stays blank, even when its supplier has a default.
  const [choice, setChoice] = useState<string | undefined>(received && fromEvidence ? suggestedAccount ?? "" : undefined);
  const [searching, setSearching] = useState(false);
  const number = choice ?? accounts.find((a) => a.isDefault)?.number ?? "";
  const key = bankAccountKey(number);
  const match = key ? accounts.find((account) => bankAccountKey(account.number) === key) : undefined;
  function changeNumber(value: string) {
    setChoice(value);
    onEdit();
  }
  const account = (
    <>
      <input type="hidden" name="bankAccountId" value={match?.id ?? ""} />
      <Autocomplete<RegisteredBankAccount, false, false, true>
        freeSolo
        options={accounts}
        forcePopupIcon={!!accounts.length}
        filterOptions={(options, { inputValue }) => {
          if (!searching || match || !inputValue) return options;
          const query = inputValue.trim().toLocaleLowerCase("cs");
          return options.filter((a) => [a.label, a.number].join(" ").toLocaleLowerCase("cs").includes(query));
        }}
        getOptionKey={(account) => typeof account === "string" ? account : account.id}
        getOptionLabel={(account) => typeof account === "string" ? account : account.number}
        renderOption={({ key, ...props }, account) => (
          <li key={key} {...props}>
            {[account.number, account.label, account.currencies?.join(", "), account.isDefault && "Výchozí"]
              .filter(Boolean).join(" · ")}
          </li>
        )}
        value={match ?? null}
        inputValue={number}
        onClose={() => setSearching(false)}
        onInputChange={(_, value, reason) => {
          if (reason === "input" || reason === "clear") {
            setSearching(reason === "input");
            changeNumber(value);
          }
        }}
        onChange={(_, value) => changeNumber(typeof value === "string" ? value : value?.number ?? "")}
        renderInput={(props) => (
          <TextField
            {...props}
            name="bankAccount"
            label={received ? "Účet dodavatele" : "Bankovní účet"}
            placeholder={accounts.length ? "Vyberte účet nebo zadejte číslo" : "Číslo účtu / IBAN"}
            helperText={
              match && invoice ? undefined : match
                ? [received ? "Propojeno s účtem dodavatele" : "Propojeno s účtem firmy", match.label].filter(Boolean).join(" · ")
                : number.trim()
                  ? received
                    ? "Účet není propojen s kontaktem. Před platbou ověřte číslo účtu."
                    : "Číslo se uloží pouze na doklad."
                  : undefined
            }
          />
        )}
      />
    </>
  );
  return (
    <>
      <PartnerFields
        openContact={openContact}
        initial={initial}
        compact={!!invoice}
        requireDic={invoice?.requireDic}
        received={received}
        onEdit={onEdit}
        suggestedBankAccount={received && key && key === bankAccountKey(suggestedAccount ?? "") ? suggestedAccount : undefined}
        onPartyChange={(next) => {
          // A number chosen for the previous supplier must never follow a change of supplier.
          if (received && (invoice || partner?.contactId) && partner?.contactId !== next.contactId) setChoice(fromEvidence ? "" : undefined);
          setPartner(next);
          if (invoice && partner?.contactId !== next.contactId)
            invoice.onContact(contacts.find((c) => c.id === next.contactId));
        }}
      />
      {invoice ? <div className="payment-fields">{invoice.fields}{account}</div> : account}
    </>
  );
}
