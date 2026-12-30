import { useEffect, useRef, useState, type ReactNode } from "react";
import { useBeforeUnload, useBlocker, useOutletContext } from "react-router";
import { Alert, Button, Checkbox, Dialog, DialogTitle, DialogActions, FormControlLabel, Paper, TextField } from "@mui/material";
import { styled } from "@mui/material/styles";
import Back from "@mui/icons-material/ArrowBackRounded";
import Business from "@mui/icons-material/BusinessOutlined";
import Person from "@mui/icons-material/PersonOutline";
import { useController, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ContactInput, contactVat, publishedBankAccounts, registeredContact, type Contact, type EconomicSubject,
} from "@open-accounting/ontology";
import { api, useAppDispatch } from "./state.js";
import type { Context } from "./Workspace.js";
import { useWork } from "./WorkSession.js";
import { DeleteContact } from "./DeleteContact.js";
import { ContactName } from "./ContactRegistry.js";
import { ContactPeople } from "./ContactPeople.js";
import { ContactBankAccounts } from "./BankAccounts.js";
import { LoaderButton } from "./LoaderButton.js";
import { errorText } from "./messages.js";
import { DetailColumn, DetailHeader } from "./DetailPage.styles.js";
import { PageTitle } from "./layout.js";
import type { SectionHandle } from "./EvidenceSection.js";

const Surface = styled("div")(({ theme }) => ({
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  padding: "24px 30px",
  fontSize: 14,
  "& .detail": { display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 18, overflowWrap: "anywhere" },
  "& .subject-icon": {
    flexShrink: 0, display: "grid", placeItems: "center", width: 38, height: 40,
    borderRadius: 10, background: "#eeedff", color: theme.palette.primary.main,
  },
  "& h1": { overflowWrap: "anywhere" },
  "& .fields": { display: "grid", gap: 18, gridTemplateColumns: "minmax(0, 1fr)" },
  "& .identity": { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 18, alignItems: "start" },
  "& .identity .MuiInputLabel-root.Mui-disabled": { color: theme.palette.text.secondary },
  "& .identity .MuiOutlinedInput-root": { background: "#fafbfe" },
  "& .identity .Mui-disabled .MuiOutlinedInput-notchedOutline": { borderColor: theme.palette.divider },
  "& .identity .MuiInputBase-input.Mui-disabled": {
    color: theme.palette.text.primary, WebkitTextFillColor: theme.palette.text.primary,
  },
  "& .flags": { margin: "-8px 0" },
  "& .flags .MuiFormControlLabel-label": { fontSize: 14, color: theme.palette.text.primary },
  "& .flags .Mui-checked": { color: theme.palette.primary.main },
  "@container (max-width: 580px)": {
    "& .identity": { gridTemplateColumns: "minmax(0, 1fr)" },
  },
  "@media(max-width:1130px)": { padding: 16 },
  "@media(max-width:720px)": { padding: 12, "& .detail": { gap: 12 } },
}));

type Entry = Contact | (ContactInput & { id?: never; revision?: never });
type EditorOptions = {
  entry: Entry;
  suggestedBankAccount?: string;
};
export type ContactEditorRequest = EditorOptions & {
  fromDocument: "select" | "edit";
  saved: (contact: Contact) => void;
};
type Props = EditorOptions & {
  back: () => void;
  saved?: (contact: Contact) => void;
  fromDocument?: ContactEditorRequest["fromDocument"];
  revision?: number;
  children?: ReactNode;
};

export function fromRegistry(subject: EconomicSubject): ContactInput {
  return {
    ...registeredContact(subject),
    bankAccounts: publishedBankAccounts(subject.registry.vat, () => crypto.randomUUID()),
  };
}

function Identity({ contact }: { contact: Entry }) {
  const { vatPayer } = contactVat(contact);
  return (
    <>
      <div className="identity">
        <TextField disabled multiline label="Název" value={contact.name} />
        <TextField disabled multiline label="Sídlo" value={contact.seat} />
        <TextField disabled label="IČO" value={contact.ico || "—"} />
        <TextField disabled label="DIČ" value={contact.dic || "—"} />
        <TextField disabled label="Datová schránka" value={contact.dataBoxes?.[0] || "—"} />
        <TextField disabled multiline label="E-mail" value={contact.email || "—"} />
      </div>
      {vatPayer !== undefined && (
        <div className="flags">
          <FormControlLabel label="Plátce DPH" control={<Checkbox checked={vatPayer} disabled />} />
        </div>
      )}
    </>
  );
}

function LeaveGuard({ shouldBlock, busy }: { shouldBlock: () => boolean; busy: boolean }) {
  const blocker = useBlocker(shouldBlock);
  useBeforeUnload((event) => {
    if (shouldBlock()) event.preventDefault();
  });
  if (blocker.state !== "blocked") return null;
  return <DiscardChanges busy={busy} resume={blocker.reset} discard={blocker.proceed} />;
}

function DiscardChanges({ busy, resume, discard }: { busy: boolean; resume: () => void; discard: () => void }) {
  return (
    <Dialog open onClose={resume}>
      <DialogTitle>Zahodit neuložené změny kontaktu?</DialogTitle>
      <DialogActions>
        <Button onClick={resume}>Pokračovat v úpravách</Button>
        <Button color="error" disabled={busy} onClick={discard}>Zahodit</Button>
      </DialogActions>
    </Dialog>
  );
}

export function ContactPage({ entry, back, saved, suggestedBankAccount, fromDocument, revision, children }: Props) {
  const { scope, workspace } = useOutletContext<Context>();
  const session = useWork();
  const [put] = api.usePutContactMutation();
  const dispatch = useAppDispatch();
  const completed = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const peopleSection = useRef<SectionHandle>(null);
  const accountsSection = useRef<SectionHandle>(null);
  const [leaving, setLeaving] = useState(false);
  const { control, handleSubmit, reset, setError, formState: { isDirty, isSubmitting, submitCount, errors } } =
    useForm<ContactInput>({
      defaultValues: { ...entry, people: entry.people ?? [], bankAccounts: entry.bankAccounts ?? [] },
      mode: "onTouched",
      shouldFocusError: false,
      resolver: zodResolver(ContactInput),
    });
  const { field: accounts } = useController({ control, name: "bankAccounts" });

  // Both tables stay mounted when collapsed. Wait for the submitted errors before choosing a field.
  useEffect(() => {
    if (!submitCount) return;
    const first = form.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]');
    if (!first) return;
    peopleSection.current?.reveal(first);
    accountsSection.current?.reveal(first);
    first.focus();
  }, [submitCount]);

  // The invoice stays mounted and already owns the router's navigation blocker.
  function leave() {
    if (fromDocument && isDirty) setLeaving(true);
    else back();
  }
  const reuse = fromDocument === "select" && !isDirty && entry.id ? entry : undefined;
  const save = handleSubmit(async (contact) => {
    if (!saved || isSubmitting) return;
    if (reuse) return saved(reuse);
    try {
      const workspace = session.id
        ? (await session.stage({ type: "contact", id: entry.id, data: contact })).workspace
        : await put({ scope, data: { contact, id: entry.id, revision: entry.revision } }).unwrap();
      completed.current = true;
      if (!session.id) dispatch(api.util.upsertQueryEntries([{ endpointName: "workspace", arg: scope, value: workspace }]));
      saved(workspace.contacts.at(-1)!);
    } catch (error) {
      setError("root", { message: errorText(error) });
    }
  });

  useEffect(() => {
    const previous = document.title;
    document.title = entry.name + " · Kontakty · Open Accounting";
    return () => { document.title = previous; };
  }, [entry.name]);

  const Icon = entry.registry?.ares?.kind === "osvc" ? Person : Business;
  const subtitle = !entry.id ? "Nový kontakt" : revision ? "Údaje k dokladu" : undefined;
  const showCurrent = revision !== undefined && workspace.contacts.some((c) => c.id === entry.id);
  const unchanged = !!entry.id && !isDirty;
  return (
    <Surface data-view="contact">
      <DetailColumn role="region" aria-label="Detail kontaktu">
        <DetailHeader>
          <span className="subject-icon"><Icon fontSize="small" /></span>
          <div>
            <PageTitle><ContactName contact={entry} /></PageTitle>
            {subtitle && <small>{subtitle}</small>}
          </div>
          {saved && entry.id && !fromDocument && !session.id && (
            <DeleteContact
              contact={entry}
              dirty={isDirty}
              disabled={isSubmitting}
              onDeleted={() => {
                completed.current = true;
                back();
              }}
            />
          )}
          <Button
            className="go-back"
            startIcon={<Back />}
            aria-label={fromDocument ? "Zpět na doklad" : showCurrent ? "Aktuální kontakt" : "Zpět na kontakty"}
            onClick={leave}
            disabled={isSubmitting}
          >
            <span className="caption">{showCurrent ? "Aktuální kontakt" : "Zpět"}</span>
          </Button>
        </DetailHeader>
        <div className="detail">
          <Paper variant="outlined">
            <form ref={form} autoComplete="off" noValidate onSubmit={save}>
              <div className="fields">
                <Identity contact={entry} />
                <ContactPeople
                  control={control}
                  sectionRef={peopleSection}
                  readOnly={!saved}
                  disabled={isSubmitting}
                />
                <ContactBankAccounts
                  sectionRef={accountsSection}
                  accounts={accounts.value ?? []}
                  onChange={accounts.onChange}
                  published={entry.registry?.vat?.accounts}
                  suggestedBankAccount={suggestedBankAccount}
                  submitted={submitCount > 0}
                  readOnly={!saved}
                  disabled={isSubmitting}
                />
                {errors.root?.message && <Alert severity="error">{errors.root.message}</Alert>}
              </div>
              {saved && (
                <div className="actions">
                  <Button
                    disabled={isSubmitting || (unchanged && !fromDocument)}
                    onClick={() => entry.id && !fromDocument ? reset() : leave()}
                  >
                    Zrušit
                  </Button>
                  <LoaderButton loading={isSubmitting} disabled={unchanged && !reuse}>
                    {reuse ? "Použít kontakt" : session.id ? "Uložit do návrhu" : entry.id ? "Uložit" : "Přidat"}
                  </LoaderButton>
                </div>
              )}
            </form>
          </Paper>
          {children}
        </div>
        {leaving && <DiscardChanges busy={isSubmitting} resume={() => setLeaving(false)} discard={back} />}
        {saved && !fromDocument && (
          <LeaveGuard shouldBlock={() => !completed.current && (isDirty || isSubmitting)} busy={isSubmitting} />
        )}
      </DetailColumn>
    </Surface>
  );
}
