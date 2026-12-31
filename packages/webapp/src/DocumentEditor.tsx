import { useWork } from "./WorkSession.js";
import { api } from "./state.js";
import type { BusinessLine, Activity, Invoice, ReceivedInvoice } from "@open-accounting/ontology";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Checkbox, FormControlLabel, IconButton, Paper, TextField } from "@mui/material";
import Delete from "@mui/icons-material/DeleteOutline";
import Close from "@mui/icons-material/Close";
import Add from "@mui/icons-material/Add";
import Back from "@mui/icons-material/ArrowBack";
import { Link, Navigate, useLocation, useOutletContext, useSearchParams } from "react-router";
import {
  ProfileDay,
  documentRows,
  evidenceDirections,
  invoiceDates,
  invoicedSupply,
  periodAt,
  sameParty,
  type Book,
  type Direction,
  type EvidenceDocument,
  type Register,
  type VatClassification,
} from "@open-accounting/ontology";
import { useDraft } from "./Draft.js";
import { InvoiceEditor } from "./InvoiceEditor.js";
import { InvoiceDates } from "./InvoiceDates.js";
import { InvoiceExtras } from "./InvoiceExtras.js";
import { AccountingDateField } from "./AccountingDateField.js";
import { IssuedPayment, PaymentSymbols } from "./InvoicePayment.js";
import { PostingPresetField } from "./PostingPresetField.js";
import { VatClassificationField } from "./VatClassificationField.js";
import { useInvoiceVat } from "./InvoiceVat.js";
import { DocumentPartner } from "./DocumentPartner.js";
import { useDocumentIdentifiers } from "./DocumentIdentifiers.js";
import { ContactPage, type ContactEditorRequest } from "./ContactPage.js";
import { FilePicker, openEvidenceFile, previewType } from "./DocumentFiles.js";
import { LoaderButton } from "./LoaderButton.js";
import type { Context } from "./Workspace.js";
import { Editor } from "./DocumentEditor.styles.js";
import { errorText } from "./messages.js";
import { money } from "./display.js";
import { agendaPath, documentPath, isAdvance, ordersEnabled } from "./paths.js";
import { useCloseOverlay } from "./navigation.js";
import {
  documentDefaults,
  invoiceKinds,
  isInvoiceKind,
  kinds,
  paymentMethods,
  previewDocument,
  readDocument,
  registerFor,
  rowLink,
  type InvoiceKind,
} from "./documentForm.js";
const select = { select: { native: true }, inputLabel: { shrink: true } };
const amount = { htmlInput: { inputMode: "decimal" as const } };
const day = { inputLabel: { shrink: true } };
const linkedKind = { correction: "invoice", "advance-tax": "advance", final: "advance-tax" } as const;
function availableReferences(book: Book, direction: Direction, kind: InvoiceKind) {
  if (!(kind in linkedKind)) return [];
  const source = linkedKind[kind as keyof typeof linkedKind];
  const used = new Set(book.supporting?.flatMap((d) => (d.kind === "final" ? d.advanceIds : [])));
  const rates = new Map(
    [...book.invoices, ...(book.purchases ?? []), ...(book.supporting ?? [])].map((d) => [
      d.id,
      "rate" in d && d.rate !== "mixed" ? d.rate : null,
    ]),
  );
  return documentRows(book)
    .filter(
      (d) =>
        d.direction === direction && d.kind === source && !used.has(d.id) && (source === "advance" || rates.get(d.id)),
    )
    .map((d) => ({ ...d, rate: rates.get(d.id) }));
}

const Lines = memo(function Lines({
  received,
  classification,
  taxable,
  byLine,
  edit,
  initial,
  review,
}: {
  initial?: (Partial<BusinessLine> & { unit?: string; productCode?: string; rate?: number })[];
  review?: boolean;
  classification?: VatClassification;
  received: boolean;
  taxable: boolean;
  byLine: boolean;
  edit: () => void;
}) {
  const [ids, set] = useState(() => (initial?.length ? initial.map((_, i) => i + 1) : [1]));
  const nextId = useRef(ids.length + 1);
  return (
    <>
      <div className="line-title">
        <h2>Položky faktury</h2>
        <Button
          startIcon={<Add />}
          data-action="add-item"
          disabled={ids.length >= 100}
          onClick={() => {
            set([...ids, nextId.current++]);
            edit();
          }}
        >
          Přidat položku
        </Button>
      </div>
      {ids.map((id, index) => (
        <div key={id} className={byLine ? "line by-line" : "line"}>
          {!received && <input type="hidden" name="kind" value={initial?.[id - 1]?.kind ?? ""} />}
          <TextField
            className="description"
            name="description"
            label="Popis"
            defaultValue={initial?.[id - 1]?.description}
            required
          />
          <PostingPresetField received={received} line={index} />
          <VatClassificationField received={received} line={index} inherited={classification} />
          <TextField
            name="productCode"
            className="code"
            label="Kód"
            defaultValue={initial?.[id - 1]?.productCode}
            slotProps={{ htmlInput: { maxLength: 64 } }}
          />
          <TextField
            name="quantity"
            className="quantity"
            label="Množství"
            required
            defaultValue={initial?.[id - 1]?.quantity ?? (review ? "" : 1)}
            slotProps={{ htmlInput: { inputMode: "decimal" } }}
          />
          <TextField
            name="unit"
            className="unit"
            label="MJ"
            defaultValue={initial?.[id - 1]?.unit}
            slotProps={{ htmlInput: { maxLength: 16 } }}
          />
          <TextField
            className="price"
            name="unitNet"
            defaultValue={initial?.[id - 1]?.unitNet}
            label={taxable ? "Cena/MJ bez DPH" : "Cena/MJ v Kč"}
            slotProps={amount}
            required
          />
          {byLine && (
            <TextField
              select
              name="lineRate"
              className="rate"
              label="DPH"
              required
              defaultValue={initial?.[id - 1]?.rate ?? (review ? "" : 21)}
              slotProps={select}
            >
              {review && <option value="">—</option>}
              <option value="21">21 %</option>
              <option value="12">12 %</option>
            </TextField>
          )}
          <IconButton
            data-action="remove-item"
            aria-label="Odebrat položku"
            disabled={ids.length === 1}
            onClick={() => {
              set(ids.filter((n) => n !== id));
              edit();
            }}
          >
            <Delete />
          </IconButton>
        </div>
      ))}
    </>
  );
});
export function DocumentEditor({ page, editingId }: { page: Register; editingId?: string }) {
  const {
    root,
    scope,
    workspace: { book },
  } = useOutletContext<Context>();
  const [params] = useSearchParams();
  const id = !editingId && ordersEnabled ? params.get("supply") : null;
  const evidenceId = editingId ? null : params.get("evidence");
  const session = useWork();
  const { currentData: server, error } = api.useEvidenceQuery(scope, { skip: (!id && !evidenceId) || !!session.id });
  const currentData = session.detail?.projection?.evidence ?? server;
  if (page === "issuedAdvance" || (page === "invoice" && params.has("type") && params.get("type") !== "invoice"))
    return <Navigate replace to={agendaPath(root, "invoice")} />;
  if (editingId) {
    const invoice = (page === "invoice" ? book.invoices : book.purchases)?.find((item) => item.id === editingId);
    if (!invoice || session.id) return <Navigate replace to={agendaPath(root, page)} />;
    return <EditorForm key={editingId} page={page} editing={invoice} />;
  }
  if (!ordersEnabled && params.has("supply")) return <Navigate replace to={agendaPath(root, page)} />;
  if (evidenceId !== null) {
    if (evidenceId && !currentData && !error) return <p>Načítám podklad…</p>;
    const source = currentData?.documents.find((doc) => doc.id === evidenceId);
    if (source?.status === "pending")
      return (
        <Alert severity="info">
          Nejprve zkontrolujte přepis. <Link to={root + "/inbox/" + source.id}>Otevřít podklad</Link>
        </Alert>
      );
    const kind = source?.data.kind;
    const direction = page === "purchase" || page === "receivedAdvance" ? "received" : "issued";
    if (
      id ||
      !source ||
      !isInvoiceKind(kind) ||
      params.get("type") !== kind ||
      registerFor(direction, kind) !== page ||
      source.files.some((file) => currentData?.pendingFiles?.includes(file)) ||
      !evidenceDirections(source, book.company).includes(direction)
    )
      return (
        <Alert severity="warning">
          Tento podklad nelze použít pro vybraný doklad. <Link to={root + "/inbox"}>Zpět na podklady</Link>
        </Alert>
      );
    const fileName = currentData?.artifacts.find((f) => f.id === source.files[0])?.name;
    return <EditorForm key={page + kind + source.id} page={page} evidence={source} fileName={fileName} />;
  }
  if (params.has("type") && !isInvoiceKind(params.get("type"))) return <Navigate replace to={agendaPath(root, page)} />;
  if (id) {
    if (!currentData && !error) return <p>Načítám plnění…</p>;
    const from = currentData?.activities.find(
      (a) =>
        a.id === id &&
        a.kind === "supply" &&
        ((page === "invoice" && a.seller === book.company.ico) ||
          (page === "purchase" && a.buyer === book.company.ico)),
    );
    if (!from || (currentData && invoicedSupply(currentData, id)))
      return <Alert severity="warning">Plnění není dostupné nebo už má fakturu</Alert>;
    return <EditorForm key={id} page={page} from={from} />;
  }
  return <EditorForm key={page + params.toString()} page={page} />;
}
function EditorForm({
  page,
  editing: existing,
  from,
  evidence,
  fileName,
}: {
  page: Register;
  editing?: Invoice | ReceivedInvoice;
  from?: Activity;
  evidence?: EvidenceDocument;
  fileName?: string;
}) {
  const {
    root,
    scope,
    today,
    workspace: { book, contacts, documents },
  } = useOutletContext<Context>();
  const session = useWork();
  // Keep the original revision for the whole edit, even after a background refresh.
  const [editing] = useState(existing);
  const back = editing ? documentPath(root, page, editing.id) : evidence ? root + "/inbox/" + evidence.id : agendaPath(root, page);
  const close = useCloseOverlay(back);
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const received = page === "purchase" || page === "receivedAdvance";
  const direction = received ? "received" : "issued";
  const defaults = useMemo(() => evidence && documentDefaults(evidence.data, direction), [evidence, direction]);
  const ico = defaults?.ico ?? (received ? from?.seller : from?.buyer);
  const matches = contacts.filter((c) => ico ? c.ico === ico : defaults?.dic && c.dic === defaults.dic);
  const contact = matches.length === 1 && (!defaults?.dic || defaults.dic === matches[0].dic) ? matches[0] : undefined;
  const partner =
    defaults || ico
      ? {
          ico: contact?.ico ?? ico,
          name: contact?.name || defaults?.name || "",
          seat: contact?.seat ?? "",
          dic: defaults?.dic ?? contact?.dic ?? "",
          contactId: contact?.id,
          contactRevision: contact?.revision,
        }
      : undefined;
  const options = from || editing ? invoiceKinds.filter((k) => k === "invoice") : invoiceKinds;
  const kind = options.find((k) => k === params.get("type")) ?? (isAdvance(page) ? "advance" : "invoice");
  const register = registerFor(direction, kind);
  const dates = useMemo(() => invoiceDates(today, 14), [today]);
  const [numberDate, setNumberDate] = useState(
    received ? (evidence ? "" : dates.issuedOn) : (defaults?.issuedOn ?? dates.issuedOn),
  );
  const [supply, setSupply] = useState(defaults?.taxableOn ?? from?.date ?? dates.suppliedOn);
  const [vatMode, setVatMode] = useState<string>(() => defaults ? String(defaults.rate ?? "") : "21");
  const [classification, setClassification] = useState<VatClassification>();
  const [file, attach] = useState<File>();
  const [fileError, setFileError] = useState(false);
  const [reference, link] = useState(params.get("original") ?? "");
  const eligible = useMemo(() => {
    const refs = availableReferences(book, direction, kind);
    return evidence
      ? refs.filter((ref) => evidenceDirections(evidence, book.company, ref.party).includes(direction))
      : refs;
  }, [book, direction, kind, evidence]);
  const original = eligible.find((r) => r.id === reference);
  const linked = kind in linkedKind;
  const ordinary = kind === "invoice";
  const invoice = ordinary || kind === "advance" || kind === "final";
  const title = invoice
    ? received ? "Nová přijatá faktura" : "Nová vydaná faktura"
    : received ? "Nový přijatý doklad" : "Nový vydaný doklad";
  const taxable = received ? vatMode !== "none" : periodAt(book.company, ProfileDay.safeParse(supply).data ?? dates.suppliedOn).vatStatus === "payer";
  const read = (f: FormData) => readDocument(f, kind, direction);
  const manual = ordinary && !evidence && !from;
  const vat = useInvoiceVat(!manual && !received && (ordinary || linked) ? supply : undefined);
  const draft = useDraft(
    scope,
    read,
    (ws, cmd) => {
      if (cmd.type === "settle") return agendaPath(root, page);
      const row = documentRows(ws.book).find(
        (r) => r.direction === direction && r.kind === kind && r.number === cmd.data.number,
      );
      return row ? rowLink(root, row) : agendaPath(root, register);
    },
    file,
    from ? { supplyId: from.id } : evidence ? { evidenceId: evidence.id } : undefined,
    manual && !received,
    editing,
  );
  const { busy, error, form, submit, prompt, edit } = draft;
  const [summary, setSummary] = useState<{ label: string; amount?: string }>({ label: "Doplňte údaje pro výpočet částky" });
  const pending = useRef(0);
  const updatePreview = useCallback(() => {
    if (!form.current) return;
    const data = new FormData(form.current);
    try {
      if (data.get("unitNet") || data.get("amount") || data.get("net")) {
        const selected = data.get("documentKind")?.toString();
        const command = readDocument(data, isInvoiceKind(selected) ? selected : kind, direction);
        return setSummary(previewDocument(book, command, documents.postingPresets, documents.postingDefaults));
      }
      setSummary({ label: "Doplňte údaje pro výpočet částky" });
    } catch (e) {
      setSummary({ label: errorText(e) });
    }
  }, [book, form, direction, kind, documents.postingPresets, documents.postingDefaults]);
  useEffect(() => {
    if (evidence && form.current?.matches(":valid")) updatePreview();
  }, [evidence, form, updatePreview]);
  useEffect(() => () => cancelAnimationFrame(pending.current), []);
  const refresh = () => {
    edit();
    cancelAnimationFrame(pending.current);
    pending.current = requestAnimationFrame(updatePreview);
  };
  const changeType = (next: string) => {
    if (!isInvoiceKind(next)) return;
    // Changing type replaces the form, so use the same leave guard as the back button.
    setParams({ type: next }, { replace: true, state });
  };
  const [partnerEditor, openContact] = useState<ContactEditorRequest>();
  const closeContact = () => openContact(undefined);
  const identifiers = useDocumentIdentifiers({ received, kind, date: numberDate, invoice, initial: defaults });
  // Keep the uncontrolled document fields, selected files and scroll position while editing a contact.
  const editor = manual ? (
    <InvoiceEditor
      editing={editing}
      draft={draft}
      received={received}
      dates={dates}
      hidden={!!partnerEditor}
      openContact={openContact}
      close={close}
      file={file}
      attach={attach}
      changeType={changeType}
    />
  ) : (
    <Editor data-document-editor hidden={!!partnerEditor}>
      <form onSubmit={(event) => vat.request() ? event.preventDefault() : submit(event)} ref={form} onChange={refresh}>
        <div className="heading">
          <h1>{title}</h1>
          <Button startIcon={<Back />} data-action="close" disabled={busy} onClick={() => void close()}>
            Zpět
          </Button>
        </div>
        <Paper variant="outlined">
          {vat.notice}
          {evidence && (
            <Alert
              severity="info"
              sx={{ overflowWrap: "anywhere", flexWrap: "wrap" }}
              action={fileName && evidence.files[0] && (
                <Button
                  type="button"
                  size="small"
                  onClick={() => {
                    setFileError(false);
                    void openEvidenceFile(scope, { id: evidence.files[0], name: fileName }).catch(() => setFileError(true));
                  }}
                >
                  {previewType(fileName) ? "Otevřít originál" : "Stáhnout originál"}
                </Button>
              )}
            >
              Podklad <Link to={back}>{fileName ?? evidence.data.number ?? kinds[kind]}</Link>
              {defaults?.amount && " · " + money(defaults.amount) + " Kč"}
              <br />
              Při uložení se doklad propojí s podkladem.
              {fileError && <div role="alert">Soubor se nepodařilo načíst.</div>}
            </Alert>
          )}
          {from && (
            <Alert severity="info">
              Plnění {from.number} · Při uložení se ověří strany, datum plnění a shoda položek
            </Alert>
          )}
          <fieldset className="section" disabled={busy}>
            {received ? (
              <TextField
                select
                label="Typ dokladu"
                name="documentKind"
                disabled={!!evidence}
                value={kind}
                onChange={(e) => changeType(e.target.value)}
                slotProps={select}
              >
                {options.map((k) => (
                  <option key={k} value={k} disabled={k === "correction"}>
                    {kinds[k]}
                  </option>
                ))}
              </TextField>
            ) : (
              <>
                <input type="hidden" name="documentKind" value="invoice" />
                <div className="grid header-fields">{identifiers.number}{identifiers.series}</div>
                <div className="grid">
                  <PostingPresetField received={false} />
                  {ordinary && <VatClassificationField received={false} onSelect={setClassification} />}
                </div>
                {ordinary && (
                  <div className="grid">
                    <InvoiceDates issuedOn={numberDate} suppliedOn={supply} dueOn={defaults?.dueOn ?? dates.dueOn}
                      onIssue={setNumberDate} onSupply={setSupply} />
                  </div>
                )}
              </>
            )}
            {received && !session.id && !evidence && (
              <div className="attachment">
                <FilePicker
                  label={file ? "Změnit PDF" : "Připojit PDF"}
                  pick={(f) => {
                    attach(f);
                    edit();
                  }}
                />
                <span>{file?.name ?? "Originál dokladu · PDF do 5 MB"}</span>
                {file && (
                  <IconButton
                    aria-label="Odebrat PDF"
                    size="small"
                    onClick={() => {
                      attach(undefined);
                      edit();
                    }}
                  >
                    <Close fontSize="small" />
                  </IconButton>
                )}
              </div>
            )}
            {linked && (
              <>
                <TextField
                  select
                  label={
                    kind === "correction"
                      ? "Původní faktura"
                      : kind === "final"
                        ? "Daňový doklad k záloze"
                        : "Zálohová faktura"
                  }
                  name={kind === "final" ? "advanceIds" : "originalId"}
                  required
                  value={original?.id ?? ""}
                  onChange={(e) => link(e.target.value)}
                  slotProps={select}
                >
                  <option value="">Vyberte doklad</option>
                  {eligible.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.document ?? r.number} · {r.party.name} · {money(r.amount)} Kč
                    </option>
                  ))}
                </TextField>
                {!eligible.length && (
                  <Alert severity="info">
                    {kind === "correction"
                      ? "Nejdříve zaevidujte původní fakturu s DPH"
                      : kind === "final"
                        ? "Chybí dosud nevyúčtovaný daňový doklad k záloze"
                        : "Nejdříve zaevidujte zálohovou fakturu"}
                  </Alert>
                )}
                {kind === "final" && original && (
                  <div className="links" key={original.id}>
                    {eligible
                      .filter(
                        (r) => r.id !== original.id && r.rate === original.rate && sameParty(r.party, original.party),
                      )
                      .map((r) => (
                        <FormControlLabel
                          key={r.id}
                          control={<Checkbox name="advanceIds" value={r.id} />}
                          label={"Započíst také " + (r.document ?? r.number) + " · " + money(r.amount) + " Kč"}
                        />
                      ))}
                  </div>
                )}
              </>
            )}
            {contact && defaults?.name && contact.name !== defaults.name && (
              <Alert severity="warning">
                V podkladu je uvedeno „{defaults.name}“. V kontaktech má tento subjekt název „{contact.name}“.
              </Alert>
            )}
            <DocumentPartner
              openContact={openContact}
              key={original?.id ?? "new"}
              received={received}
              initial={original?.party ?? partner}
              fromEvidence={!!evidence}
              suggestedAccount={defaults?.bankAccount}
              onEdit={refresh}
            />
          </fieldset>
          {(received || !ordinary) && (
            <fieldset className="section" disabled={busy}>
              <h2>{invoice ? "Údaje faktury" : "Údaje dokladu"}</h2>
              {received && identifiers.group}
              {received && ordinary && (
                <div className="grid header-fields">
                  <PaymentSymbols initial={defaults} />
                  <TextField select name="paymentMethod" label="Forma úhrady" defaultValue="" slotProps={select}>
                    <option value="">Neuvedena</option>
                    {Object.entries(paymentMethods).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  </TextField>
                </div>
              )}
              <div className="grid header-fields">
                <TextField
                  type="date"
                  name="issuedOn"
                  label="Vystaveno"
                  required
                  defaultValue={defaults?.issuedOn ?? dates.issuedOn}
                  onChange={received ? undefined : (e) => setNumberDate(e.target.value)}
                  slotProps={day}
                />
                {received && (
                  <TextField
                    type="date"
                    name="receivedOn"
                    label="Přijato"
                    required
                    defaultValue={evidence ? "" : dates.issuedOn}
                    onChange={(e) => setNumberDate(e.target.value)}
                    slotProps={day}
                  />
                )}
                {ordinary && (
                  <TextField
                    type="date"
                    name="suppliedOn"
                    label="Datum plnění"
                    required
                    defaultValue={defaults?.taxableOn ?? from?.date ?? dates.suppliedOn}
                    slotProps={day}
                    onChange={(e) => setSupply(e.target.value)}
                  />
                )}
                {ordinary && <AccountingDateField suppliedOn={supply} />}
                {ordinary && <TextField type="date" name="vatControlStatementDate" label="Datum KH DPH" slotProps={day} />}
                {linked && (
                  <TextField
                    type="date"
                    name="taxableOn"
                    label={
                      kind === "advance-tax" ? "Přijetí úplaty" : kind === "correction" ? "Datum opravy" : "Datum plnění"
                    }
                    required
                    defaultValue={defaults ? (kind === "final" ? defaults.taxableOn : "") : dates.suppliedOn}
                    onChange={(event) => setSupply(event.target.value)}
                    slotProps={day}
                  />
                )}
                {kind !== "advance-tax" && (
                  <TextField
                    type="date"
                    name="dueOn"
                    label="Splatnost"
                    required={!linked}
                    defaultValue={defaults?.dueOn ?? dates.dueOn}
                    slotProps={day}
                  />
                )}
              </div>
            </fieldset>
          )}
          <fieldset className="section" disabled={busy}>
            {ordinary && (
              <div className="grid header-fields">
                {received || taxable ? (
                  <TextField
                    select
                    name="rate"
                    label={received ? "DPH dodavatele" : "DPH"}
                    value={vatMode}
                    required
                    onChange={(e) => setVatMode(e.target.value)}
                    slotProps={select}
                  >
                    {evidence && <option value="">Vyberte…</option>}
                    <option value="21">21 %</option>
                    <option value="12">12 %</option>
                    <option value="mixed">Podle položek</option>
                    {received && <option value="none">Bez DPH</option>}
                  </TextField>
                ) : (
                  <span className="help">Tuzemská faktura bez DPH</span>
                )}
                {received && <PostingPresetField received />}
                {received && <VatClassificationField received onSelect={setClassification} />}
              </div>
            )}
            {ordinary ? (
              <Lines
                initial={defaults?.lines ?? from?.lines}
                classification={classification}
                review={!!evidence}
                taxable={taxable}
                byLine={taxable && vatMode === "mixed"}
                received={received}
                edit={refresh}
              />
            ) : (
              <>
                <h2>{kinds[kind]}</h2>
                <TextField
                  name="description"
                  label={kind === "correction" ? "Důvod opravy" : kind === "advance" ? "Účel zálohy" : "Popis"}
                  defaultValue={kind === "correction" ? undefined : defaults?.description}
                  required
                />
                {kind === "correction" && (
                  <TextField
                    select
                    name="change"
                    label="Směr opravy"
                    required={!!evidence}
                    defaultValue={evidence ? "" : "decrease"}
                    slotProps={select}
                  >
                    {evidence && <option value="">Vyberte…</option>}
                    <option value="decrease">Snížení</option>
                    <option value="increase">Zvýšení</option>
                  </TextField>
                )}
                <TextField
                  name={linked ? "net" : "amount"}
                  defaultValue={linked ? undefined : defaults?.amount}
                  label={
                    kind === "correction"
                      ? "Rozdíl základu bez znaménka v Kč"
                      : kind === "final"
                        ? "Celý základ před odečtením záloh v Kč"
                        : linked
                          ? "Základ daně v Kč"
                          : "Částka v Kč"
                  }
                  required
                  slotProps={amount}
                />
              </>
            )}
            <div className="grid">
              {linked && (
                <TextField
                  key={original?.id ?? kind}
                  select
                  name="rate"
                  label={received ? "DPH dodavatele" : "DPH"}
                  defaultValue={original?.rate ?? (defaults ? (defaults.rate === "mixed" ? "" : defaults.rate ?? "") : 21)}
                  required={!!evidence}
                  slotProps={select}
                >
                  {evidence && !original?.rate && <option value="">Vyberte…</option>}
                  {([21, 12] as const)
                    .filter((n) => !original?.rate || n === original.rate)
                    .map((n) => (
                      <option key={n} value={n}>
                        {n} %
                      </option>
                    ))}
                </TextField>
              )}
            </div>
            {!received && ordinary && (
              <>
                <IssuedPayment initial={defaults} variableSymbol={identifiers.variableSymbol} edit={refresh} />
                <InvoiceExtras />
              </>
            )}
            <output className="summary">{summary.label}</output>
            {defaults?.amount && summary.amount && defaults.amount !== summary.amount && (
              <Alert severity="warning">
                V podkladu je celkem {money(defaults.amount)} Kč, na faktuře {money(summary.amount)} Kč.
                Zkontrolujte položky, DPH a zaokrouhlení.
              </Alert>
            )}
            {(!ordinary || received) && (
              <span className="help">
                {kind === "advance"
                  ? "Výzva k úhradě bez zaúčtování a bez vlivu na DPH"
                  : "Pouze evidence dokladu bez zaúčtování a bez uplatnění odpočtu DPH"}
              </span>
            )}
            {error && <Alert severity="error">{error}</Alert>}
          </fieldset>
          <div className="actions">
            <Button disabled={busy} onClick={() => void close()}>
              Zrušit
            </Button>
            <LoaderButton loading={busy} disabled={linked && !original}>
              {session.id ? "Uložit do návrhu" : !invoice ? "Uložit doklad" : received ? "Uložit fakturu" : "Vystavit fakturu"}
            </LoaderButton>
          </div>
        </Paper>
      </form>
      {prompt}
      {vat.dialog}
    </Editor>
  );
  return (
    <>
      {editor}
      {partnerEditor && (
        <ContactPage
          {...partnerEditor}
          back={closeContact}
          saved={(contact) => {
            partnerEditor.saved(contact);
            closeContact();
          }}
        />
      )}
    </>
  );
}
