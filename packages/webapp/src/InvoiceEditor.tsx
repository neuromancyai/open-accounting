import { useCallback, useEffect, useRef, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { useOutletContext } from "react-router";
import {
  Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Menu, MenuItem, Paper, TextField, Tooltip,
} from "@mui/material";
import Back from "@mui/icons-material/ArrowBackRounded";
import Expand from "@mui/icons-material/ExpandMoreRounded";
import Preview from "@mui/icons-material/PictureAsPdfOutlined";
import Close from "@mui/icons-material/CloseRounded";
import {
  ContractError, ProfileDay, bookWithoutInvoice, contactVat, invoiceDates, issue, periodAt, pinDocumentLinks, profile,
  purchaseAmounts, purchaseTax, receive, type Diagnostic, type Invoice, type Purchase, type ReceivedInvoice, type Sale, type SupplierAmounts,
} from "@open-accounting/ontology";
import type { Context } from "./Workspace.js";
import { useWork } from "./WorkSession.js";
import type { useDraft } from "./Draft.js";
import type { ContactEditorRequest } from "./ContactPage.js";
import { DetailHeader } from "./DetailPage.styles.js";
import { PageTitle } from "./layout.js";
import { DocumentPartner } from "./DocumentPartner.js";
import { useDocumentIdentifiers } from "./DocumentIdentifiers.js";
import { FilePicker } from "./DocumentFiles.js";
import { invoiceKinds, paymentMethods, readDocument, type InvoiceKind } from "./documentForm.js";
import { DocumentTypeOption } from "./DocumentType.js";
import { directions } from "./Documents.js";
import { errorText } from "./messages.js";
import { LoaderButton } from "./LoaderButton.js";
import type { SectionHandle } from "./EvidenceSection.js";
import { InvoiceDates } from "./InvoiceDates.js";
import { InvoiceExtras } from "./InvoiceExtras.js";
import { IssuedPayment, PaymentSymbols } from "./InvoicePayment.js";
import { InvoiceSurface, InvoiceColumn } from "./InvoiceEditor.styles.js";
import { InvoiceLines } from "./InvoiceLines.js";
import { invoiceField, type InvoiceFields } from "./InvoiceField.js";
import { PostingPresetField } from "./PostingPresetField.js";
import { VatClassificationField } from "./VatClassificationField.js";
import { useInvoiceVat } from "./InvoiceVat.js";
import { InvoicePdf, PdfDialog } from "./InvoicePdf.js";
import { invoiceTotals, InvoiceTotals, type Totals } from "./InvoiceTotals.js";
import { SupplierAmountsDialog } from "./SupplierAmountsDialog.js";

const select = { select: { native: true }, inputLabel: { shrink: true } };

// Older receipts without item lines and the editor's one-line equivalent
// can produce the same amounts with differently ordered object keys.
function taxKey(tax: ReceivedInvoice["tax"]) {
  const parts = tax.rate === "mixed" ? tax.breakdown : [tax];
  return JSON.stringify(parts.map(({ taxableOn, rate, net, vat }) => [taxableOn, rate, net, vat]));
}

type Props = {
  draft: ReturnType<typeof useDraft>;
  editing?: Invoice | ReceivedInvoice;
  received: boolean;
  dates: ReturnType<typeof invoiceDates>;
  openContact: (request: ContactEditorRequest) => void;
  hidden: boolean;
  close: () => void;
  changeType: (next: InvoiceKind) => void;
  file?: File;
  attach: (file?: File) => void;
};

export function InvoiceEditor({ draft, editing, received, dates, openContact, hidden, close, changeType, file, attach }: Props) {
  const { workspace: { book, contacts, documents } } = useOutletContext<Context>();
  const { busy, error, form, edit, report, commit } = draft;
  const session = useWork();
  const direction = received ? "received" : "issued";
  const { Icon, colors } = directions[direction];
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const purchase = editing && "supplier" in editing ? editing : undefined;
  const sale = editing && "buyer" in editing ? editing : undefined;
  const [classification, setClassification] = useState(editing?.vatClassification);
  const [issued, setIssued] = useState(editing?.issuedOn ?? dates.issuedOn);
  const [receivedOn, setReceivedOn] = useState(purchase?.receivedOn ?? dates.issuedOn);
  const identifiers = useDocumentIdentifiers({
    received, kind: "invoice", invoice: true, date: received ? receivedOn : issued, editing,
  });
  const [supply, setSupply] = useState(editing?.suppliedOn);
  const [supplierTax, setSupplierTax] = useState(purchase?.rate !== null);
  const defaults = ProfileDay.safeParse(issued).success ? invoiceDates(issued, 14) : dates;
  const supplied = supply ?? defaults.suppliedOn;
  const vat = useInvoiceVat(received ? undefined : supplied, form);
  const supplyDate = ProfileDay.safeParse(supplied).data;
  const taxable = received ? supplierTax : periodAt(book.company, supplyDate ?? dates.suppliedOn).vatStatus === "payer";
  const [totals, setTotals] = useState<Totals | null>();
  const [adjusting, adjust] = useState(false);
  const [override, setOverride] = useState<{ calculation: string; amounts: SupplierAmounts } | undefined>(() => {
    if (!purchase?.supplierVat && !purchase?.supplierTotal) return;
    return {
      calculation: taxKey(purchaseTax(purchase)),
      amounts: { supplierVat: purchase.supplierVat, supplierTotal: purchase.supplierTotal },
    };
  });
  const stale = override && totals && override.calculation !== taxKey(totals.tax);
  const summary = totals && override && !stale ? purchaseAmounts(totals.tax, override.amounts) : totals;
  const [preview, show] = useState<{ invoice: Invoice; sale: Sale }>();
  const [pendingPurchase, confirmPurchase] = useState<Purchase>();
  const [original, showOriginal] = useState(false);
  const fields = useForm<InvoiceFields>({ mode: "onTouched", shouldUnregister: true, shouldFocusError: false });
  const partner = useRef<SectionHandle>(null);
  const payment = useRef<SectionHandle>(null);
  const items = useRef<SectionHandle>(null);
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

  function focusError() {
    requestAnimationFrame(() => {
      const input = form.current?.querySelector<HTMLElement>('input[aria-invalid="true"], select[aria-invalid="true"]');
      if (!input) return;
      for (const section of [partner, payment, items]) section.current?.reveal(input);
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }

  function fieldErrors(reason: unknown) {
    const issues = reason instanceof ContractError ? reason.issues : (reason as { data?: { errors?: Diagnostic[] } })?.data?.errors;
    if (!Array.isArray(issues)) return false;
    let handled = false;
    for (const { code, pointer } of issues) {
      const key = pointer.split("/").at(-1) ?? "";
      const name = code === "duplicate-document" ? "document"
        : code === "contact-mismatch" ? "name"
        : code === "bank-account-mismatch" ? "bankAccount"
        : code === "series-changed" || code === "series-mismatch" ? "number" : key;
      if (!invoiceField(name)) continue;
      fields.setError(name, { type: "contract", message: code });
      handled = true;
    }
    if (handled) {
      show(undefined);
      focusError();
    }
    return handled;
  }

  function review() {
    if (!form.current || busy || preview || pendingPurchase || vat.request(true)) return;
    if (form.current.querySelector('select[name=linePostingPreset][aria-invalid="true"]')) return focusError();
    report("");
    try {
      const command = readDocument(new FormData(form.current), "invoice", direction);
      const base = editing ? bookWithoutInvoice(book, editing.id) : book;
      if (command.type === "issue") {
        command.data.postingDefaultsRevision = documents.postingDefaults.revision;
        const invoice = issue.run(base, command.data, documents.postingPresets, documents.postingDefaults, sale);
        pinDocumentLinks(invoice.buyer, "issued", invoice, contacts, documents.bankAccounts ?? [], editing);
        show({ invoice, sale: command.data });
      } else if (command.type === "receive") {
        if (override) {
          // Recheck the submitted rows even if the latest live calculation is still queued.
          const tax = purchaseTax(command.data);
          if (override.calculation !== taxKey(tax)) {
            setTotals(purchaseAmounts(tax));
            adjust(true);
            return;
          }
          Object.assign(command.data, override.amounts);
        }
        const invoice = receive.run(base, command.data, documents.postingPresets, purchase);
        pinDocumentLinks(invoice.supplier, "received", invoice, contacts, documents.bankAccounts ?? [], editing);
        if (editing) confirmPurchase(command.data);
        else void commit(command, fieldErrors);
      }
    } catch (reason) {
      if (!fieldErrors(reason)) report(errorText(reason));
    }
  }

  const dateFields = (
    <div className="dates">
      <InvoiceDates issuedOn={issued} suppliedOn={supplied} dueOn={defaults.dueOn}
        onIssue={setIssued} onSupply={setSupply} initial={editing}
        receipt={received ? { receivedOn, onReceive: setReceivedOn } : undefined} />
    </div>
  );

  return (
    <InvoiceSurface hidden={hidden} data-document-editor data-direction={direction}>
      <InvoiceColumn>
        <DetailHeader>
          <span className="direction-icon" style={colors}><Icon fontSize="small" /></span>
          <div className="title">
            <PageTitle>{editing ? `Upravit fakturu ${editing.number}` : received ? "Nová přijatá faktura" : "Nová vydaná faktura"}</PageTitle>
            {received && !editing && (
              <>
                <Tooltip title="Typ dokladu">
                  <IconButton size="small" aria-label="Typ dokladu" aria-haspopup="menu" disabled={busy}
                    onClick={(event) => setMenu(event.currentTarget)}>
                    <Expand fontSize="small" />
                  </IconButton>
                </Tooltip>
                <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
                  {invoiceKinds.map((kind) => (
                    <MenuItem key={kind} disabled={kind === "correction"} selected={kind === "invoice"} onClick={() => {
                      setMenu(null);
                      if (kind !== "invoice") changeType(kind);
                    }}>
                      <DocumentTypeOption kind={kind} />
                    </MenuItem>
                  ))}
                </Menu>
              </>
            )}
          </div>
          <Button className="go-back" disabled={busy} startIcon={<Back />} onClick={close} aria-label="Zpět na faktury">
            <span className="caption">Zpět</span>
          </Button>
        </DetailHeader>
        <div className="detail">
          <Paper variant="outlined">
            {vat.notice}
            <FormProvider {...fields}>
              <form ref={form} noValidate onSubmit={fields.handleSubmit(review, focusError)} onChange={refresh} autoComplete="off" className={direction}>
                <fieldset disabled={busy} className="invoice-fields">
                  <input type="hidden" name="documentKind" value="invoice" />
                  <input type="hidden" name="rate" value={taxable ? "mixed" : "none"} />
                  {editing?.note && <input type="hidden" name="note" value={editing.note} />}
                  {!received && (
                    <>
                      <div className="invoice-number">
                        {identifiers.number}
                        {identifiers.series}
                      </div>
                      <div className="posting-fields">
                        <PostingPresetField received={false} initial={sale?.postingPreset} />
                        <VatClassificationField received={false} initial={sale?.vatClassification} onSelect={setClassification} />
                      </div>
                      {dateFields}
                    </>
                  )}
                  <DocumentPartner
                    received={received}
                    initial={purchase?.supplier ?? sale?.buyer}
                    fromEvidence={false}
                    openContact={openContact}
                    onEdit={refresh}
                    invoice={{
                      section: partner,
                      editing,
                      requireDic: received && taxable,
                      onContact: (contact) => setSupplierTax(contact ? contactVat(contact).vatPayer ?? !!contact.dic : true),
                      fields: received && (
                        <>
                          {identifiers.group}
                          <PaymentSymbols initial={purchase} />
                          <TextField select name="paymentMethod" label="Forma úhrady"
                            defaultValue={editing ? editing.paymentMethod ?? "" : "transfer"} slotProps={select}>
                            <option value="">Neuvedena</option>
                            {Object.entries(paymentMethods).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                          </TextField>
                        </>
                      ),
                    }}
                  />
                  {received && dateFields}
                  {received && (
                    <div className="posting-fields">
                      <TextField select label="DPH dodavatele" value={taxable ? "vat" : "none"} slotProps={select}
                        onChange={(e) => setSupplierTax(e.target.value === "vat")}>
                        <option value="vat">S DPH</option>
                        <option value="none">Bez DPH</option>
                      </TextField>
                      <PostingPresetField received initial={purchase?.postingPreset} />
                      <VatClassificationField received initial={purchase?.vatClassification} onSelect={setClassification} />
                    </div>
                  )}
                  {taxable && supplyDate && (supplyDate < profile.from || supplyDate > profile.through) && (
                    <Alert severity="info">
                      Výpočet DPH používá pravidla pro rok {profile.from.slice(0, 4)}. Zkontrolujte sazby pro datum plnění.
                    </Alert>
                  )}
                  {!received && (
                    <IssuedPayment section={payment} editing={sale} variableSymbol={identifiers.variableSymbol} edit={refresh} />
                  )}
                  <InvoiceLines editing={editing} received={received} taxable={taxable} edit={refresh} classification={classification} section={items} />
                  {!received && <InvoiceExtras precision={sale?.precision} />}
                </fieldset>
                <div className="invoice-totals">
                  <InvoiceTotals taxable={taxable} totals={summary} adjust={received && (
                    <Button size="small" disabled={!totals || busy} color={stale ? "warning" : "primary"} onClick={() => adjust(true)}>
                      {stale ? "Zkontrolovat částky" : override ? "Částky podle dokladu" : "Upravit částky"}
                    </Button>
                  )} />
                </div>
                {error && !preview && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
                <div className="actions">
                  {received && !editing && !session.id && (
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
                    {!received ? "Náhled PDF" : editing ? "Uložit změny" : session.id ? "Uložit do návrhu" : "Přijmout fakturu"}
                  </LoaderButton>
                </div>
              </form>
            </FormProvider>
          </Paper>
        </div>
        {draft.prompt}
        {vat.dialog}
        {adjusting && totals && (
          <SupplierAmountsDialog tax={totals.tax} initial={override?.amounts} close={() => adjust(false)}
            apply={(amounts) => {
              setOverride(amounts && { calculation: taxKey(totals.tax), amounts });
              adjust(false);
              edit();
            }} />
        )}
        {original && file && <PdfDialog file={file} title="Originál faktury" filename={file.name} onClose={() => showOriginal(false)} />}
        {pendingPurchase && (
          <Dialog open onClose={() => confirmPurchase(undefined)} aria-labelledby="invoice-change-title">
            <DialogTitle id="invoice-change-title">Uložit změny přijaté faktury?</DialogTitle>
            <DialogContent>
              Změny se projeví v evidenci faktur. Původní verze zůstane v historii.
            </DialogContent>
            <DialogActions>
              <Button onClick={() => confirmPurchase(undefined)}>Zpět k úpravám</Button>
              <Button variant="contained" onClick={() => {
                confirmPurchase(undefined);
                void commit({ type: "receive", data: pendingPurchase }, fieldErrors);
              }}>Uložit změny</Button>
            </DialogActions>
          </Dialog>
        )}
        {preview && (
          <InvoicePdf
            invoice={preview.invoice}
            editing={!!editing}
            onClose={() => show(undefined)}
            busy={busy}
            error={error}
            onIssue={() => void commit({ type: "issue", data: preview.sale }, fieldErrors)}
          />
        )}
      </InvoiceColumn>
    </InvoiceSurface>
  );
}
