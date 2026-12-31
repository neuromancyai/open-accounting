import { useState, type ReactNode, type RefObject } from "react";
import { Autocomplete } from "@mui/material";
import { InvoiceField } from "./InvoiceField.js";
import type { SectionHandle } from "./EvidenceSection.js";
import { useOutletContext } from "react-router";
import { bankAccountKey, type Contact, type Invoice, type Party, type RegisteredBankAccount } from "@open-accounting/ontology";
import { PartnerFields } from "./Contacts.js";
import type { ContactEditorRequest } from "./ContactPage.js";
import type { Context } from "./Workspace.js";

type Props = {
  received: boolean;
  invoice?: {
    section: RefObject<SectionHandle | null>;
    editing?: Pick<Invoice, "bankAccount" | "bankAccountId">;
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

type AccountProps = {
  accounts: RegisteredBankAccount[];
  received?: boolean;
  compact?: boolean;
  saved?: Pick<Invoice, "bankAccount" | "bankAccountId">;
  choice?: string;
  change: (value: string) => void;
};

function BankAccountField({ accounts, received, compact, saved, choice, change }: AccountProps) {
  const [searching, setSearching] = useState(false);
  const number = saved ? saved.bankAccount ?? "" : choice ?? accounts.find((a) => a.isDefault)?.number ?? "";
  const key = bankAccountKey(number);
  const match = key ? accounts.find((account) =>
    (!saved || saved.bankAccountId === account.id) && bankAccountKey(account.number) === key) : undefined;
  return (
    <>
      <input type="hidden" name="bankAccountId" value={saved?.bankAccountId ?? match?.id ?? ""} />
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
            change(value);
          }
        }}
        onChange={(_, value) => change(typeof value === "string" ? value : value?.number ?? "")}
        renderInput={(props) => (
          <InvoiceField
            {...props}
            name="bankAccount"
            value={number}
            label={received ? "Účet dodavatele" : "Bankovní účet"}
            placeholder={accounts.length ? "Vyberte účet nebo zadejte číslo" : "Číslo účtu / IBAN"}
            helperText={
              (match && compact) || saved?.bankAccountId ? undefined : match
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
}

export function IssuerBankAccount({ editing, edit }: { editing?: Invoice; edit: () => void }) {
  const { workspace: { documents } } = useOutletContext<Context>();
  const [choice, setChoice] = useState<string>();
  return (
    <BankAccountField compact accounts={documents.bankAccounts ?? []} choice={choice}
      saved={choice === undefined ? editing : undefined}
      change={(value) => { setChoice(value); edit(); }} />
  );
}

export function DocumentPartner({ received, invoice, initial, fromEvidence, suggestedAccount, onEdit, openContact }: Props) {
  const { workspace: { contacts } } = useOutletContext<Context>();
  const [partner, setPartner] = useState(initial);
  const [choice, setChoice] = useState<string | undefined>(fromEvidence ? suggestedAccount ?? "" : undefined);
  if (!received) {
    return <PartnerFields compact received={false} editingInvoice={!!invoice?.editing} sectionRef={invoice?.section}
      initial={initial} openContact={openContact} onEdit={onEdit} />;
  }

  const contact = contacts.find((c) => c.id === partner?.contactId);
  const accounts = contact?.bankAccounts ?? [];
  const saved = choice === undefined ? invoice?.editing : undefined;
  const key = bankAccountKey(saved ? saved.bankAccount ?? "" : choice ?? accounts.find((a) => a.isDefault)?.number ?? "");
  const account = (
    <BankAccountField received compact={!!invoice} accounts={accounts} saved={saved} choice={choice}
      change={(value) => { setChoice(value); onEdit(); }} />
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
        suggestedBankAccount={key && key === bankAccountKey(suggestedAccount ?? "") ? suggestedAccount : undefined}
        onPartyChange={(next) => {
          // A number chosen for the previous supplier must never follow a change of supplier.
          if ((invoice || partner?.contactId) && partner?.contactId !== next.contactId)
            setChoice(fromEvidence || invoice?.editing ? "" : undefined);
          setPartner(next);
          if (invoice && partner?.contactId !== next.contactId)
            invoice.onContact(contacts.find((c) => c.id === next.contactId));
        }}
      />
      {invoice ? <div className="payment-fields">{invoice.fields}{account}</div> : account}
    </>
  );
}
