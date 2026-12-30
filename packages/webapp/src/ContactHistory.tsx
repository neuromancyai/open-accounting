import { useState } from "react";
import { useOutletContext } from "react-router";
import { Alert, Avatar, Button, LinearProgress, Paper, TextField } from "@mui/material";
import { styled } from "@mui/material/styles";
import AddContact from "@mui/icons-material/PersonAddAltOutlined";
import Edit from "@mui/icons-material/EditOutlined";
import Send from "@mui/icons-material/SendRounded";
import type { ContactHistoryEntry } from "@open-accounting/cloud";
import { contactVat, type Contact, type RegisteredBankAccount } from "@open-accounting/ontology";
import { ContactPage } from "./ContactPage.js";
import { vatLabel } from "./ContactRegistry.js";
import { personText } from "./ContactPeople.js";
import { date } from "./display.js";
import { LoaderButton } from "./LoaderButton.js";
import { errorText } from "./messages.js";
import { api, useAppDispatch, type Scope } from "./state.js";
import { Timeline, TimelineItem, TimelineSection, TimelineTime } from "./Timeline.js";
import { useWork } from "./WorkSession.js";
import type { Context } from "./Workspace.js";

const Panel = styled(TimelineSection)(({ theme }) => ({
  "& form .MuiOutlinedInput-root": {
    flexDirection: "column",
    alignItems: "stretch",
    gap: 10,
    padding: "14px 14px 12px",
    borderRadius: 11,
    backgroundColor: "transparent",
  },
  "& form .MuiButton-root": { alignSelf: "flex-end" },
  "& .comment": { minWidth: 0, padding: 16 },
  "& .comment header": { display: "flex", alignItems: "center", gap: 10, lineHeight: "18px" },
  "& .comment .MuiAvatar-root": {
    width: 32, height: 32, fontSize: 12, fontWeight: 700, backgroundColor: theme.palette.primary.main,
  },
  "& .comment time": { display: "block" },
  "& .comment p": { margin: "12px 0 0", whiteSpace: "pre-wrap" },
  "@container (max-width: 520px)": {
    "& .comment": { padding: 14 },
  },
}));

function accountText(account: RegisteredBankAccount) {
  return [account.number, account.label, account.currencies?.join(", "), account.isDefault && "výchozí"]
    .filter(Boolean).join(" · ");
}

function identity(contact: Contact) {
  const { vatPayer, vatUnreliable } = contactVat(contact);
  return {
    Název: contact.name,
    IČO: contact.ico,
    DIČ: contact.dic,
    Sídlo: contact.seat,
    "E-mail": contact.email,
    "Datová schránka": contact.dataBoxes?.[0],
    "Plátce DPH": vatPayer === undefined ? undefined : vatPayer ? "Ano" : "Ne",
    "Nespolehlivý pro DPH": vatUnreliable === undefined ? undefined : vatUnreliable ? "Ano" : "Ne",
  };
}

function fields(contact: Contact): Record<string, string | undefined> {
  const { vat, ares } = contact.registry ?? {};
  return {
    ...identity(contact),
    "Kód právní formy": ares?.legalForm,
    "Doručovací adresa": ares?.deliveryAddress,
    "DIČ skupiny": ares?.vatGroupDic,
    "Kód finančního úřadu": ares?.taxOffice,
    "CZ-NACE": ares?.activities?.join(", "),
    "Vznik": ares?.foundedOn && date(ares.foundedOn),
    "Zánik": ares?.endedOn && date(ares.endedOn),
    "Registr DPH": vat && vatLabel({ registry: contact.registry }),
    "Zveřejnění nespolehlivosti": vat?.unreliableSince && date(vat.unreliableSince),
    "Zveřejněné účty": vat?.accounts.map((a) => a.number + " od " + date(a.publishedOn)).sort().join(", "),
  };
}

function rowChanges<T extends { id: string }>(
  label: string,
  before: T[] | undefined,
  after: T[] | undefined,
  text: (item: T) => string,
) {
  const previous = new Map(before?.map((row) => [row.id, text(row)]));
  const current = new Map(after?.map((row) => [row.id, text(row)]));
  return Array.from(new Set([...previous.keys(), ...current.keys()]), (id) => ({
    label,
    from: previous.get(id),
    to: current.get(id),
  }));
}

function Changes({ before, after }: { before: Contact; after: Contact }) {
  const old = fields(before);
  const next = fields(after);
  const changes = [
    ...Object.keys(next).map((label) => ({ label, from: old[label], to: next[label] })),
    ...rowChanges("Kontaktní osoba", before.people, after.people, personText),
    ...rowChanges("Bankovní účet", before.bankAccounts, after.bankAccounts, accountText),
  ];
  const visible = changes.filter(({ from, to }) => (from || "") !== (to || ""));
  return (
    <div className="details">
      {visible.map(({ label, from, to }, index) => (
        <div key={index}>
          {label} · {from ? <del>{from}</del> : "—"} → {to || "—"}
        </div>
      ))}
      {!visible.length && before.registry?.checkedAt !== after.registry?.checkedAt && "Aktualizace údajů z registrů"}
    </div>
  );
}

function CommentForm({ scope, contactId }: { scope: Scope; contactId: string }) {
  const [text, setText] = useState("");
  const [post, { isLoading, error }] = api.useCommentContactMutation();
  const dispatch = useAppDispatch();
  async function submit() {
    if (!text.trim() || isLoading) return;
    const { data } = await post({ scope, contactId, text: text.trim() });
    if (!data) return;
    dispatch(api.util.upsertQueryEntries([{ endpointName: "contactHistory", arg: { scope, contactId }, value: data }]));
    setText("");
  }
  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <TextField
          multiline
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          placeholder="Napište komentář ke kontaktu…"
          disabled={isLoading}
          slotProps={{
            htmlInput: { maxLength: 2000, "aria-label": "Komentář ke kontaktu" },
            input: {
              endAdornment: (
                <LoaderButton loading={isLoading} disabled={!text.trim()} startIcon={<Send />}>
                  Odeslat
                </LoaderButton>
              ),
            },
          }}
        />
      </form>
      {error && <Alert severity="error">{errorText(error)}</Alert>}
    </>
  );
}

function Event({ entry }: { entry: ContactHistoryEntry }) {
  if (entry.type === "comment") {
    const initials = entry.actor.name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("");
    return (
      <Paper component="article" variant="outlined" className="comment" aria-label="Komentář">
        <header>
          <Avatar aria-hidden="true">{initials.toLocaleUpperCase("cs") || "?"}</Avatar>
          <div>
            <strong>{entry.actor.name}</strong>
            <TimelineTime value={entry.time} />
          </div>
        </header>
        <p>{entry.text}</p>
      </Paper>
    );
  }
  const saved = entry.after;
  if (entry.type === "initial") return <div>Původní stav · {saved.name}</div>;
  const Icon = entry.before ? Edit : AddContact;
  const title = entry.before ? "Úprava kontaktu" : "Vytvoření kontaktu";
  return (
    <div className="event">
      <TimelineTime value={entry.time} />
      <Icon />
      <div>
        <strong>{entry.actor.name}</strong> · {title}
        {entry.before ? (
          <Changes before={entry.before} after={saved} />
        ) : (
          <div className="details">{saved.name}</div>
        )}
      </div>
    </div>
  );
}

export function ContactHistory({ contactId, revision, back, saved }: {
  contactId: string;
  revision?: number;
  back: () => void;
  saved: (contact: Contact) => void;
}) {
  const { scope, workspace } = useOutletContext<Context>();
  const session = useWork();
  const current = workspace.contacts.find((c) => c.id === contactId);
  const proposed = session.detail?.preview?.effects.filter((e) => e.kind === "contact" && e.target === contactId);
  const draft = revision === undefined
    ? proposed?.some((e) => !e.before) && current
    : proposed?.map((e) => e.after as Contact).find((c) => c.revision === revision);
  const { currentData, error } = api.useContactHistoryQuery(
    { scope, contactId }, { skip: !!draft || (!current && revision === undefined) },
  );
  let entries = currentData ?? [];
  let displayed = draft || current;
  if (revision !== undefined && !draft) {
    if (!currentData && !error) return <LinearProgress />;
    // Cut off events at the requested revision, including comments posted later on the same day.
    const index = entries.findIndex((e) => e.type !== "comment" && e.after.revision === revision);
    const version = entries[index];
    displayed = version && version.type !== "comment" ? version.after : undefined;
    entries = entries.slice(index);
  }
  if (!displayed) return (
    <Alert severity="warning" action={<Button onClick={back}>Zpět</Button>}>
      {error ? errorText(error) : "Kontakt není dostupný."}
    </Alert>
  );
  const writable = revision === undefined && workspace.role !== "reader";
  return (
    <ContactPage
      key={contactId + "/" + (revision ?? "current") + "/" + displayed.revision}
      entry={displayed}
      back={back}
      revision={revision}
      saved={writable ? saved : undefined}
    >
      {draft ? (
        <div><Alert severity="info">Kontakt je zatím jen v návrhu.</Alert></div>
      ) : (
        <Panel>
          <h2>Události</h2>
          {error ? <Alert severity="error">{errorText(error)}</Alert> : !currentData ? <LinearProgress /> : (
            <Timeline aria-label="Historie kontaktu">
              {entries.slice().reverse().map((entry, index) => (
                <TimelineItem key={index} data-card={entry.type === "comment" || undefined}>
                  <Event entry={entry} />
                </TimelineItem>
              ))}
            </Timeline>
          )}
          {writable && !session.id && <CommentForm scope={scope} contactId={contactId} />}
        </Panel>
      )}
    </ContactPage>
  );
}
