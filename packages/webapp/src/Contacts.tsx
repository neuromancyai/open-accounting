import { useMemo, useRef, useState, type RefObject } from "react";
import { Alert, Autocomplete, Button, InputAdornment, LinearProgress, TextField } from "@mui/material";
import { styled } from "@mui/material/styles";
import Add from "@mui/icons-material/Add";
import Business from "@mui/icons-material/BusinessOutlined";
import Edit from "@mui/icons-material/Edit";
import Search from "@mui/icons-material/SearchRounded";
import { useOutletContext, useSearchParams } from "react-router";
import { documentRows, type ContactInput, type Contact, type Party } from "@open-accounting/ontology";
import type { Workspace } from "@open-accounting/cloud";
import { Heading, type Context } from "./Workspace.js";
import { api } from "./state.js";
import { errorText } from "./messages.js";
import { ContactPage, fromRegistry, type ContactEditorRequest } from "./ContactPage.js";
import { ContactDialog } from "./ContactDialog.js";
import { contactRows, ContactTable, type ContactSort } from "./ContactTable.js";
import { ContactHistory } from "./ContactHistory.js";
import { EvidenceSection, type SectionHandle } from "./EvidenceSection.js";
import { InvoiceField } from "./InvoiceField.js";
import { RegisterPanel } from "./Agendas.styles.js";
import { RegisterPagination } from "./RegisterTable.js";
import { Content, Tools } from "./layout.js";
import { tableHeaderBackground } from "./theme.js";

const Grid = styled("div")({
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  gap: 14,
  "@media(max-width:550px)": { gridTemplateColumns: "1fr" },
  "&.buyer": {
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    "& > :first-child": { gridColumn: "1/-1" },
  },
});
const BuyerName = styled("span")({ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" });
const PartySection = styled("section")({
  display: "grid",
  gap: 16,
  "& .picker": { display: "flex", gap: 12, alignItems: "center" },
  "& .picker > button": { whiteSpace: "nowrap", flexShrink: 0 },
  "@media(max-width:550px)": { "& .picker": { alignItems: "stretch", flexDirection: "column", gap: 6 } },
});
const labels = { ico: "IČO", dic: "DIČ", seat: "Sídlo" };
type Entry = ContactInput & Partial<Pick<Contact, "id" | "revision">>;

function contactOptions({ contacts, book }: Workspace) {
  const entries: Entry[] = [...contacts];
  const seen = new Set(contacts.map((c) => c.ico));
  for (const { party: p } of documentRows(book)) {
    if (!p.ico || p.contactId || seen.has(p.ico)) continue;
    seen.add(p.ico);
    entries.push(p);
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name, "cs"));
}
const blank: Entry = { name: "", seat: "", dic: "" };

export function Contacts() {
  const { scope, workspace } = useOutletContext<Context>();
  const [params, setParams] = useSearchParams();
  const ico = params.get("new");
  const contactId = params.get("contact") || (ico && workspace.contacts.find((c) => c.ico === ico)?.id);
  // Only the document itself determines which saved contact details to display.
  const record = params.get("record");
  const partner = record && contactId
    ? workspace.book.invoices.find((invoice) => invoice.id === record)?.buyer
      ?? workspace.book.purchases?.find((invoice) => invoice.id === record)?.supplier
    : undefined;
  const revision = partner?.contactId === contactId ? partner?.contactRevision : undefined;
  const [query, search] = useState("");
  const [lookup, setLookup] = useState<string>();
  const [sort, setSort] = useState<ContactSort>({ key: "name", direction: "asc" });
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const rows = useMemo(() => contactRows(workspace.contacts, query, sort), [workspace.contacts, query, sort]);
  const writable = workspace.role !== "reader";
  const { currentData, error } = api.useContactRegistryQuery(
    { scope, ico: ico ?? "" }, { skip: !ico || !writable || !!contactId },
  );
  const pending = useMemo(() => currentData && fromRegistry(currentData), [currentData]);
  const back = () => {
    const current = revision !== undefined && workspace.contacts.find((c) => c.id === contactId);
    setParams(current ? { contact: current.id } : {}, { replace: true });
  };
  const saved = (contact: Contact) => setParams({ contact: contact.id }, { replace: true });
  const dialog = lookup !== undefined && writable && (
    <ContactDialog
      initial={lookup}
      close={() => setLookup(undefined)}
      select={({ registry: { ares } }) => {
        setLookup(undefined);
        const match = workspace.contacts.find((contact) => contact.ico === ares.ico);
        setParams(match ? { contact: match.id } : { new: ares.ico });
      }}
    />
  );
  if (contactId && record && revision === undefined) return (
    <Alert severity="warning" action={<Button onClick={back}>Zpět</Button>}>Kontakt k dokladu není dostupný.</Alert>
  );
  if (contactId) return <ContactHistory contactId={contactId} revision={revision} back={back} saved={saved} />;
  if (ico) {
    if (!writable || error) return (
      <Alert severity="warning" action={<Button onClick={back}>Zpět</Button>}>
        {error ? errorText(error) : "Máte přístup pouze pro čtení."}
      </Alert>
    );
    if (!pending) return <LinearProgress />;
    return <ContactPage key={ico} entry={pending} saved={saved} back={back} />;
  }

  // Deleting the last contact on a page can reduce the page count.
  const currentPage = Math.min(page, Math.max(0, Math.ceil(rows.length / rowsPerPage) - 1));
  const start = currentPage * rowsPerPage;
  return (
    <>
      <Heading page="people">
        {writable && (
          <Button data-contact-actions variant="contained" startIcon={<Add />} onClick={() => setLookup("")}>
            Přidat kontakt
          </Button>
        )}
      </Heading>
      <Content>
        <RegisterPanel variant="outlined">
          <Tools sx={{ bgcolor: tableHeaderBackground }}>
            <TextField
              fullWidth
              type="search"
              placeholder="Hledat kontakt, osobu nebo účet…"
              slotProps={{
                htmlInput: { "aria-label": "Hledat kontakt, osobu nebo účet" },
                input: {
                  startAdornment: (
                    <InputAdornment position="start" disablePointerEvents>
                      <Search fontSize="small" color="action" />
                    </InputAdornment>
                  ),
                },
              }}
              value={query}
              onChange={(e) => {
                search(e.target.value);
                setPage(0);
              }}
            />
          </Tools>
          <ContactTable
            key={`${currentPage}/${rowsPerPage}`}
            rows={rows.slice(start, start + rowsPerPage)}
            writable={writable}
            query={query}
            sort={sort}
            onSort={(next) => {
              setSort(next);
              setPage(0);
            }}
          />
          <RegisterPagination
            count={rows.length}
            total={workspace.contacts.length}
            page={currentPage}
            rowsPerPage={rowsPerPage}
            onChange={(next, size) => {
              setPage(next);
              setRowsPerPage(size);
            }}
          />
        </RegisterPanel>
        {dialog}
      </Content>
    </>
  );
}
export function PartnerFields({
  received,
  onEdit,
  initial,
  onPartyChange,
  suggestedBankAccount,
  openContact,
  compact = false,
  editingInvoice = false,
  sectionRef,
  requireDic,
}: {
  received: boolean;
  onEdit: () => void;
  initial?: Party;
  compact?: boolean;
  editingInvoice?: boolean;
  sectionRef?: RefObject<SectionHandle | null>;
  requireDic?: boolean;
  onPartyChange?: (party: Party) => void;
  suggestedBankAccount?: string;
  openContact: (request: ContactEditorRequest) => void;
}) {
  const { workspace } = useOutletContext<Context>();
  const [party, update] = useState<Party>(initial ?? blank);
  const [lookup, setLookup] = useState<string>();
  const localSection = useRef<SectionHandle>(null);
  const section = sectionRef ?? localSection;
  const directoryOnly = compact && !received;
  const entries = useMemo(() => directoryOnly
    ? [...workspace.contacts].sort((a, b) => a.name.localeCompare(b.name, "cs"))
    : contactOptions(workspace), [directoryOnly, workspace]);
  const linked = workspace.contacts.find((c) => c.id === party.contactId);
  // An unchanged older invoice can still carry its original, unlinked buyer.
  const needsSelection = directoryOnly && !party.contactId && !(editingInvoice && party === initial);
  const selectionError = needsSelection ? "Vyberte odběratele z adresáře nebo přidejte nového" : undefined;
  const partnerLabel = received ? "Dodavatel" : "Odběratel";
  const change = (next: Party) => {
    update(next);
    onPartyChange?.(next);
    onEdit();
  };
  const pick = (c: Entry | null) =>
    change(
      c
        ? { contactId: c.id, contactRevision: c.revision, name: c.name, seat: c.seat, dic: c.dic, ico: c.ico }
        : compact ? blank : { ...party, contactId: undefined, contactRevision: undefined },
    );
  const fields = (
    <PartySection className={compact ? "invoice-party" : undefined}
      onInvalidCapture={(event) => {
        const input = event.target;
        if (!section.current || !(input instanceof HTMLInputElement)) return;
        if (input.closest(".MuiCollapse-hidden")) event.preventDefault();
        section.current.reveal(input);
      }}>
      <div className="picker">
        <Autocomplete<Entry, false, false, boolean>
          fullWidth
          freeSolo={compact && !directoryOnly}
          forcePopupIcon
          inputValue={compact ? party.name : undefined}
          onInputChange={(_, name, reason) => {
            if (!compact || (reason !== "input" && reason !== "clear")) return;
            // Editing a registered name starts a new, unlinked party.
            change({ ...(directoryOnly || linked || reason === "clear" ? blank : party), name });
          }}
          options={entries}
          value={linked ?? null}
          blurOnSelect
          clearText="Odpojit kontakt"
          getOptionKey={(c) => typeof c === "string" ? c : c.id ?? [c.name, c.seat, c.ico, c.dic].join(" ")}
          getOptionLabel={(c) => typeof c === "string" ? c : [c.name, c.ico, c.dic, !c.id && "Z dokladu"].filter(Boolean).join(" · ")}
          noOptionsText="Žádný kontakt"
          onChange={(_, c) => {
            if (typeof c !== "string") pick(c);
          }}
          renderInput={(p) => compact ? (
            <InvoiceField {...p} required name="name" value={party.name} label={directoryOnly ? "Název" : partnerLabel}
              placeholder="Název, IČO nebo DIČ"
              selectionError={selectionError}
              inputRef={(input: HTMLInputElement | null) => {
                input?.setCustomValidity(selectionError ?? "");
              }}
            />
          ) : <TextField {...p} label={linked ? "Propojený kontakt" : "Vybrat z kontaktů"} />}
        />
        <Button
          data-action={linked ? "edit-partner" : "create-partner"}
          startIcon={linked ? <Edit /> : <Add />}
          onClick={() => linked
            ? openContact({ entry: linked, suggestedBankAccount, saved: pick, fromDocument: "edit" })
            : setLookup(party.ico || party.dic || party.name)}
        >
          {linked ? "Upravit kontakt" : received ? "Nový dodavatel" : "Nový odběratel"}
        </Button>
      </div>
      <input type="hidden" name="contactId" value={party.contactId ?? ""} />
      <input type="hidden" name="contactRevision" value={party.contactRevision ?? ""} />
      <Grid className={directoryOnly ? "party-details buyer" : "party-details"}>
        {(["name", "seat", "ico", "dic"] as const).filter((k) => !compact || k !== "name").map((k) => (
          <InvoiceField
            key={k}
            name={k}
            required={k === "name" || (k === "seat" && !directoryOnly) || (k === "dic" && requireDic)}
            value={party[k] ?? ""}
            slotProps={{ input: { readOnly: directoryOnly || !!linked } }}
            onChange={(e) => change({ ...party, [k]: e.target.value, contactId: undefined, contactRevision: undefined })}
            label={k === "name" ? partnerLabel : labels[k]}
          />
        ))}
      </Grid>
      {lookup !== undefined && (
        <ContactDialog
          initial={lookup}
          close={() => setLookup(undefined)}
          select={(subject) => {
            setLookup(undefined);
            const existing = workspace.contacts.find((c) => c.ico === subject.registry.ares.ico);
            openContact({
              entry: existing ?? fromRegistry(subject),
              suggestedBankAccount,
              saved: pick,
              fromDocument: "select",
            });
          }}
        />
      )}
    </PartySection>
  );
  if (!directoryOnly) return fields;
  const buyerName = !needsSelection && party.name.trim();
  return (
    <EvidenceSection ref={section} icon={<Business />} defaultExpanded
      title={<>{partnerLabel}{buyerName && <BuyerName className="count" title={buyerName}>{buyerName}</BuyerName>}</>}>
      {fields}
    </EvidenceSection>
  );
}
