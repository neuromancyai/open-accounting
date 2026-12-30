import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useOutletContext } from "react-router";
import { Alert, Button, IconButton, Menu, MenuItem, Paper, TextField, Tooltip } from "@mui/material";
import Back from "@mui/icons-material/ArrowBackRounded";
import Expand from "@mui/icons-material/ExpandMoreRounded";
import Preview from "@mui/icons-material/PictureAsPdfOutlined";
import Settings from "@mui/icons-material/TuneRounded";
import Close from "@mui/icons-material/CloseRounded";
import {
  ContractError, ProfileDay, contactVat, invoiceDates, issue, periodAt, pinDocumentLinks, profile, receive,
  type Invoice, type Sale,
} from "@open-accounting/ontology";
import type { Context } from "./Workspace.js";
import { useWork } from "./WorkSession.js";
import type { useDraft } from "./Draft.js";
import type { ContactEditorRequest } from "./ContactPage.js";
import { DetailHeader } from "./DetailPage.styles.js";
import { PageTitle } from "./layout.js";
import { DocumentPartner } from "./DocumentPartner.js";
import { FilePicker } from "./DocumentFiles.js";
import { invoiceKinds, paymentMethods, readDocument, type InvoiceKind } from "./documentForm.js";
import { DocumentTypeOption } from "./DocumentType.js";
import { directions } from "./Documents.js";
import { errorText } from "./messages.js";
import { LoaderButton } from "./LoaderButton.js";
import { EvidenceSection, type SectionHandle } from "./EvidenceSection.js";
import { InvoiceSurface, InvoiceColumn } from "./InvoiceEditor.styles.js";
import { InvoiceLines } from "./InvoiceLines.js";
import { useInvoiceVat } from "./InvoiceVat.js";
import { InvoicePdf, PdfDialog } from "./InvoicePdf.js";
import { invoiceTotals, InvoiceTotals, type Totals } from "./InvoiceTotals.js";

const select = { select: { native: true }, inputLabel: { shrink: true } };
const day = { inputLabel: { shrink: true }, htmlInput: { min: profile.from, max: profile.through } };
type Props = {
  draft: ReturnType<typeof useDraft>;
  received: boolean;
  dates: ReturnType<typeof invoiceDates>;
  identifiers: (date: string) => ReactNode;
  openContact: (request: ContactEditorRequest) => void;
  hidden: boolean;
  close: () => void;
  changeType: (next: InvoiceKind) => void;
  file?: File;
  attach: (file?: File) => void;
};

export function InvoiceEditor({ draft, received, dates, identifiers, openContact, hidden, close, changeType, file, attach }: Props) {
  const { workspace: { book, contacts, documents } } = useOutletContext<Context>();
  const { busy, error, form, edit, report, commit } = draft;
  const session = useWork();
  const direction = received ? "received" : "issued";
  const { Icon, colors } = directions[direction];
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [issued, setIssued] = useState(dates.issuedOn);
  const [receivedOn, setReceivedOn] = useState(dates.issuedOn);
  const [supply, setSupply] = useState<string>();
  const [due, setDue] = useState<string>();
  const [supplierTax, setSupplierTax] = useState(true);
  const defaults = ProfileDay.safeParse(issued).success ? invoiceDates(issued, 14) : dates;
  const supplied = supply ?? defaults.suppliedOn;
  const vat = useInvoiceVat(received ? undefined : supplied, form);
  const taxable = received ? supplierTax : periodAt(book.company, ProfileDay.safeParse(supplied).data ?? dates.suppliedOn).vatStatus === "payer";
  const [totals, setTotals] = useState<Totals | null>();
  const [preview, show] = useState<{ invoice: Invoice; sale: Sale }>();
  const [original, showOriginal] = useState(false);
  const extras = useRef<SectionHandle>(null);
  const frame = useRef(0);

  const recalculate = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      if (!form.current) return;
      try {
        setTotals(invoiceTotals(book, new FormData(form.current), received));
      } catch {
        // An incomplete decimal or date is a normal intermediate input.
        setTotals(null);
      }
    });
  }, [book, form, received]);
  useEffect(() => {
    recalculate();
    return () => cancelAnimationFrame(frame.current);
  }, [recalculate]);
  function refresh() {
    edit();
    recalculate();
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || preview || vat.request(true)) return;
    report("");
    try {
      const command = readDocument(new FormData(event.currentTarget), "invoice", direction);
      if (command.type === "issue") {
        const invoice = issue.run(book, command.data);
        pinDocumentLinks(invoice.buyer, "issued", invoice, contacts, documents.bankAccounts ?? []);
        show({ invoice, sale: command.data });
      } else if (command.type === "receive") {
        const invoice = receive.run(book, command.data);
        pinDocumentLinks(invoice.supplier, "received", invoice, contacts, documents.bankAccounts ?? []);
        void commit(command);
      }
    } catch (reason) {
      report(errorText(reason));
      const field = reason instanceof ContractError && reason.field;
      const input = field && form.current?.elements.namedItem(field);
      if (input instanceof HTMLElement) {
        extras.current?.reveal(input);
        input.focus();
      }
    }
  }

  return (
    <InvoiceSurface hidden={hidden} data-document-editor data-direction={direction}>
      <InvoiceColumn>
        <DetailHeader>
          <span className="direction-icon" style={colors}><Icon fontSize="small" /></span>
          <div className="title">
            <PageTitle>{received ? "Nová přijatá faktura" : "Nová vydaná faktura"}</PageTitle>
            <Tooltip title="Typ dokladu">
              <IconButton size="small" aria-label="Typ dokladu" aria-haspopup="menu" disabled={busy}
                onClick={(event) => setMenu(event.currentTarget)}>
                <Expand fontSize="small" />
              </IconButton>
            </Tooltip>
            <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
              {invoiceKinds.map((kind) => (
                <MenuItem key={kind} selected={kind === "invoice"} onClick={() => {
                  setMenu(null);
                  if (kind !== "invoice") changeType(kind);
                }}>
                  <DocumentTypeOption kind={kind} />
                </MenuItem>
              ))}
            </Menu>
          </div>
          <Button className="go-back" disabled={busy} startIcon={<Back />} onClick={close} aria-label="Zpět na faktury">
            <span className="caption">Zpět</span>
          </Button>
        </DetailHeader>
        <div className="detail">
          <Paper variant="outlined">
            {vat.notice}
            <form ref={form} onSubmit={review} onChange={refresh} autoComplete="off" className={direction}>
              <fieldset disabled={busy} className="invoice-fields">
                <input type="hidden" name="documentKind" value="invoice" />
                <input type="hidden" name="rate" value={taxable ? "mixed" : "none"} />
                <DocumentPartner
                  received={received}
                  fromEvidence={false}
                  openContact={openContact}
                  onEdit={refresh}
                  invoice={{
                    requireDic: received && taxable,
                    onContact: (contact) => setSupplierTax(contact ? contactVat(contact).vatPayer ?? !!contact.dic : true),
                    fields: (
                      <>
                        {identifiers(received ? receivedOn : issued)}
                        <TextField select name="paymentMethod" label="Forma úhrady" defaultValue="transfer" slotProps={select}>
                          <option value="">Neuvedena</option>
                          {Object.entries(paymentMethods).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                        </TextField>
                      </>
                    ),
                  }}
                />
                <div className="dates">
                  <TextField type="date" name="issuedOn" label="Vystaveno" required value={issued}
                    onChange={(e) => setIssued(e.target.value)} slotProps={day} />
                  <TextField type="date" name="suppliedOn" label="Datum plnění" required value={supplied}
                    onChange={(e) => setSupply(e.target.value)} slotProps={day} />
                  {received && (
                    <TextField type="date" name="receivedOn" label="Přijato" required value={receivedOn}
                      onChange={(e) => setReceivedOn(e.target.value)} slotProps={day} />
                  )}
                  <TextField type="date" name="dueOn" label="Splatnost" required value={due ?? defaults.dueOn}
                    onChange={(e) => setDue(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: issued } }} />
                  {received ? (
                    <TextField select label="DPH dodavatele" value={taxable ? "vat" : "none"} slotProps={select}
                      onChange={(e) => setSupplierTax(e.target.value === "vat")}>
                      <option value="vat">S DPH</option>
                      <option value="none">Bez DPH</option>
                    </TextField>
                  ) : (
                    <TextField select name="precision" label="Zaokrouhlení" defaultValue="haler" slotProps={select}>
                      <option value="haler">Na haléře</option>
                      <option value="koruna">Na celé koruny</option>
                    </TextField>
                  )}
                </div>
                <InvoiceLines received={received} taxable={taxable} edit={refresh} />
                <EvidenceSection ref={extras} title="Další údaje" icon={<Settings />}>
                  <div className="extras" onInvalidCapture={(e) => {
                    if (e.target instanceof HTMLElement) extras.current?.reveal(e.target);
                  }}>
                    <TextField type="date" name="accountingDate" label="Datum účetního případu" slotProps={day}
                      helperText="Pokud se liší od data plnění" />
                    <TextField name="note" label="Interní poznámka" multiline maxRows={6} slotProps={{ htmlInput: { maxLength: 2000 } }} />
                  </div>
                </EvidenceSection>
              </fieldset>
              <div className="pinned">
                <InvoiceTotals taxable={taxable} totals={totals} />
              </div>
              {error && !preview && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
              <div className="actions">
                {received && !session.id && (
                  <div className="secondary attachment">
                    <FilePicker label={file ? "Změnit PDF" : "Připojit PDF"} busy={busy} pick={(next) => {
                      attach(next);
                      edit();
                    }} />
                    {file && (
                      <>
                        <Button size="small" disabled={busy} onClick={() => showOriginal(true)} startIcon={<Preview />}>
                          <span className="filename">{file.name}</span>
                        </Button>
                        <IconButton size="small" disabled={busy} aria-label="Odebrat PDF" onClick={() => {
                          attach();
                          edit();
                        }}><Close fontSize="small" /></IconButton>
                      </>
                    )}
                  </div>
                )}
                <Button disabled={busy} onClick={close}>Zrušit</Button>
                <LoaderButton loading={busy} startIcon={!received && <Preview />} data-action={received ? "save" : "preview"}>
                  {received ? session.id ? "Uložit do návrhu" : "Přijmout fakturu" : "Náhled PDF"}
                </LoaderButton>
              </div>
            </form>
          </Paper>
        </div>
        {draft.prompt}
        {vat.dialog}
        {original && file && <PdfDialog file={file} title="Originál faktury" filename={file.name} onClose={() => showOriginal(false)} />}
        {preview && (
          <InvoicePdf
            invoice={preview.invoice}
            onClose={() => show(undefined)}
            busy={busy}
            error={error}
            onIssue={() => void commit({ type: "issue", data: preview.sale })}
          />
        )}
      </InvoiceColumn>
    </InvoiceSurface>
  );
}
