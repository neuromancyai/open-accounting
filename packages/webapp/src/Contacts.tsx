import { useWork } from "./WorkSession.js";
import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Autocomplete,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TableRow,
  TableCell,
  TextField,
  TableContainer,
  TableHead,
  TableBody,
} from "@mui/material";
import { styled } from "@mui/material/styles";
import Add from "@mui/icons-material/Add";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useOutletContext } from "react-router";
import { ContactInput, documentRows, type Contact, type Party } from "@open-accounting/ontology";
import type { RegistrySuggestion, Workspace } from "@open-accounting/cloud";
import type { Context } from "./Workspace.js";
import { api, useAppDispatch } from "./state.js";
import { errorText } from "./messages.js";
import { ValidationField } from "./ValidationField.js";
import { LoaderButton } from "./LoaderButton.js";
import { AgendaTable, RegisterPanel } from "./Agendas.styles.js";
import { Tools } from "./layout.js";
const Grid = styled("div")({
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  gap: 14,
  "#contact-editor &": { paddingTop: 9 },
  "& .wide": { gridColumn: "1/-1" },
  "@media(max-width:550px)": { gridTemplateColumns: "1fr" },
});
const PartySection = styled("section")({
  display: "grid",
  gap: 16,
  "& .picker": { display: "flex", gap: 12, alignItems: "center" },
  "& .picker > button": { whiteSpace: "nowrap", flexShrink: 0 },
  "@media(max-width:550px)": { "& .picker": { alignItems: "stretch", flexDirection: "column", gap: 6 } },
});
const roles = { customer: "Odběratel", supplier: "Dodavatel", both: "Odběratel i dodavatel" };
const labels = { name: "Název nebo jméno", ico: "IČO", dic: "DIČ", seat: "Sídlo", email: "E-mail" };
type Entry = ContactInput & { id?: string };

function contactOptions({ contacts, book }: Workspace) {
  const entries: Entry[] = [...contacts];
  const seen = new Set<string>();
  const key = (p: Party) => p.ico || p.dic || p.name + " " + p.seat;
  for (const c of contacts) seen.add(key(c));
  for (const row of documentRows(book)) {
    const p = row.party;
    if (p.contactId || seen.has(key(p))) continue;
    seen.add(key(p));
    entries.push({ ...p, role: row.direction === "issued" ? "customer" : "supplier" });
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name, "cs"));
}
function AresPicker({ select }: { select: (party: RegistrySuggestion) => void }) {
  const { scope } = useOutletContext<Context>();
  const [query, search] = useState("");
  const [options, setOptions] = useState<RegistrySuggestion[]>([]);
  const [find] = api.useSearchAresMutation();
  const [lookup] = api.useLookupMutation();
  const [busy, loading] = useState(false);
  const [note, message] = useState("");
  useEffect(() => {
    let active = true;
    const name = query.trim();
    setOptions([]);
    message("");
    if (name.length < 3 || (/^\d+$/.test(name) && name.length !== 8)) {
      loading(false);
      return;
    }
    loading(true);
    const timer = setTimeout(async () => {
      try {
        const username = scope.username;
        const results = /^\d{8}$/.test(name)
          ? [await lookup({ username, ico: name }).unwrap()]
          : (await find({ username, filter: { name, start: 0 } }).unwrap()).matches;
        if (active) setOptions(results);
      } catch (e) {
        if (active) message(errorText(e));
      } finally {
        if (active) loading(false);
      }
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, scope, find, lookup]);
  return (
    <Autocomplete<RegistrySuggestion>
      options={options}
      value={null}
      loading={busy}
      loadingText="Vyhledávám…"
      noOptionsText={note || (query.length < 3 ? "Zadejte název nebo IČO" : "Žádná shoda")}
      onInputChange={(_, v) => search(v)}
      filterOptions={(opts) => opts}
      getOptionKey={(v) => v.ico}
      getOptionLabel={(v) => v.name + " · " + v.ico}
      onChange={(_, item) => {
        if (item) select(item);
      }}
      renderInput={(params) => <TextField {...params} label="Vyhledat v ARES" placeholder="Název nebo IČO" />}
    />
  );
}
function ContactDialog({
  entry,
  close,
  saved,
}: {
  entry: Entry;
  close: () => void;
  saved: (contact: Contact) => void;
}) {
  const { scope } = useOutletContext<Context>();
  const session = useWork();
  const [stageError, report] = useState("");
  const [saving, setSaving] = useState(false);
  const [put, { isLoading, error }] = api.usePutContactMutation();
  const dispatch = useAppDispatch();
  const {
    register,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm<ContactInput>({ defaultValues: entry, mode: "onTouched", resolver: zodResolver(ContactInput) });
  const save = handleSubmit(async (contact) => {
    if (session.id) {
      setSaving(true);
      try {
        const projection = await session.stage({ type: "contact", id: entry.id, data: contact });
        saved(projection.workspace.contacts.at(-1)!);
      } catch (e) {
        report(errorText(e));
      } finally {
        setSaving(false);
      }
      return;
    }
    const { data } = await put({ scope, data: { contact, id: entry.id } });
    if (!data) return;
    dispatch(api.util.upsertQueryEntries([{ endpointName: "workspace", arg: scope, value: data }]));
    saved(data.contacts.at(-1)!);
  });
  return (
    <Dialog open maxWidth="sm" onClose={close} aria-labelledby="contact-title">
      <DialogTitle id="contact-title">{entry.id ? "Upravit kontakt" : "Nový kontakt"}</DialogTitle>
      <DialogContent>
        <form
          id="contact-editor"
          noValidate
          onChange={(e) => e.stopPropagation()}
          onSubmit={(e) => {
            e.stopPropagation();
            void save(e);
          }}
        >
          <Grid>
            <div className="wide">
              <AresPicker
                select={(r) => {
                  setValue("name", r.name, { shouldValidate: true });
                  setValue("seat", r.seat, { shouldValidate: true });
                  setValue("ico", r.ico, { shouldValidate: true });
                  setValue("dic", r.dic ?? "", { shouldValidate: true });
                }}
              />
            </div>
            {(["name", "role", "ico", "dic", "seat", "email"] as const).map((key) => {
              const { ref, ...field } = register(key, key === "ico" ? { setValueAs: (v) => v || undefined } : {});
              return key === "role" ? (
                <TextField
                  key={key}
                  select
                  label="Role"
                  defaultValue={entry.role}
                  {...field}
                  inputRef={ref}
                  slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
                >
                  {Object.entries(roles).map(([v, n]) => (
                    <option key={v} value={v}>
                      {n}
                    </option>
                  ))}
                </TextField>
              ) : (
                <ValidationField
                  key={key}
                  required={key === "name" || key === "seat"}
                  {...field}
                  inputRef={ref}
                  label={labels[key]}
                  issue={errors[key]?.message}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
              );
            })}
          </Grid>
          {stageError && <Alert severity="error">{stageError}</Alert>}
          {error && <Alert severity="error">{errorText(error)}</Alert>}
        </form>
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>Zrušit</Button>
        <LoaderButton form="contact-editor" loading={isLoading || saving}>
          {session.id ? "Uložit do návrhu" : entry.id ? "Uložit kontakt" : "Vytvořit kontakt"}
        </LoaderButton>
      </DialogActions>
    </Dialog>
  );
}
const blank: Entry = { name: "", seat: "", dic: "", role: "both" };
export function Contacts() {
  const { workspace } = useOutletContext<Context>();
  const [query, search] = useState("");
  const [editor, edit] = useState<Entry>();
  const entries = useMemo(() => contactOptions(workspace), [workspace]);
  const rows = entries.filter((c) =>
    [c.name, c.ico, c.dic, c.seat, c.email]
      .join(" ")
      .toLocaleLowerCase("cs")
      .includes(query.trim().toLocaleLowerCase("cs")),
  );
  return (
    <RegisterPanel variant="outlined">
      <Tools>
        <TextField
          className="search"
          type="search"
          placeholder="Hledat kontakt…"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        {workspace.role !== "reader" && (
          <Button variant="contained" startIcon={<Add />} onClick={() => edit(blank)}>
            Nový kontakt
          </Button>
        )}
      </Tools>
      <TableContainer>
        <AgendaTable>
          <TableHead>
            <TableRow>
              {["Kontakt", "IČO", "DIČ", "Sídlo", "E-mail", "Role", ""].map((k) => (
                <TableCell key={k}>{k}</TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r, i) => (
              <TableRow key={r.id ?? i}>
                <TableCell>
                  <b>{r.name}</b>
                </TableCell>
                <TableCell>{r.ico || "—"}</TableCell>
                <TableCell>{r.dic || "—"}</TableCell>
                <TableCell>{r.seat}</TableCell>
                <TableCell>{r.email || "—"}</TableCell>
                <TableCell>{roles[r.role]}</TableCell>
                <TableCell>
                  {workspace.role !== "reader" && (
                    <Button onClick={() => edit(r)}>{r.id ? "Upravit" : "Uložit z dokladu"}</Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {!rows.length && (
              <TableRow>
                <TableCell colSpan={7} className="empty">
                  {query ? "Žádná shoda" : "Zatím nemáte žádné kontakty"}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </AgendaTable>
      </TableContainer>
      {editor && <ContactDialog entry={editor} close={() => edit(undefined)} saved={() => edit(undefined)} />}
    </RegisterPanel>
  );
}
export function PartnerFields({
  received,
  onEdit,
  initial,
}: {
  received: boolean;
  onEdit: () => void;
  initial?: Party;
}) {
  const { workspace } = useOutletContext<Context>();
  const [party, update] = useState<Party>(initial ?? blank);
  const [adding, add] = useState(false);
  const entries = useMemo(() => contactOptions(workspace), [workspace]);
  const role = received ? "supplier" : "customer";
  const pick = (c: Entry) => {
    update({ contactId: c.id, name: c.name, seat: c.seat, dic: c.dic, ico: c.ico });
    onEdit();
  };
  return (
    <PartySection>
      <div className="picker">
        <Autocomplete<Entry>
          fullWidth
          options={entries}
          value={null}
          blurOnSelect
          getOptionLabel={(c) => [c.name, c.ico, c.dic].filter(Boolean).join(" · ")}
          noOptionsText="Žádný kontakt"
          onChange={(_, c) => {
            if (c) pick(c);
          }}
          renderInput={(p) => <TextField {...p} label="Vybrat z kontaktů" />}
        />
        <Button data-action="create-partner" startIcon={<Add />} onClick={() => add(true)}>
          {received ? "Nový dodavatel" : "Nový odběratel"}
        </Button>
      </div>
      <input type="hidden" name="contactId" value={party.contactId ?? ""} />
      <Grid>
        {(["name", "seat", "ico", "dic"] as const).map((k) => (
          <TextField
            key={k}
            name={k}
            required={k === "name" || k === "seat"}
            value={party[k] ?? ""}
            onChange={(e) => update({ ...party, [k]: e.target.value })}
            label={k === "name" ? roles[role] : labels[k]}
          />
        ))}
      </Grid>
      {adding && (
        <ContactDialog
          entry={{ ...party, role }}
          close={() => add(false)}
          saved={(c) => {
            pick(c);
            add(false);
          }}
        />
      )}
    </PartySection>
  );
}
