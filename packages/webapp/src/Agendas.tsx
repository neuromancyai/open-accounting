import { InvoiceActions } from "./InvoiceActions.js";

import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Tab,
  Tabs,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import ReceiptIcon from "@mui/icons-material/DescriptionOutlined";

import {
  czk,
  documentRegistration,
  effectiveVatClassification,
  invoiceTaxBreakdown,
  invoiceTotal,
  minor,
  purchaseNet,
  type Invoice,
  type PostingPresetRef,
  type PaymentStatus,
  type Receivable,
  type ReceivedInvoice,
} from "@open-accounting/ontology";
import { date, money, pairs, statuses } from "./display.js";
import { classificationLabel } from "./VatClassificationField.js";
import { Link as RouterLink, useLocation, useOutletContext } from "react-router";
import { api } from "./state.js";
import type { Context } from "./Workspace.js";

import { Files } from "./DocumentFiles.js";
import { paymentMethods } from "./documentForm.js";
import { InvoiceContext } from "./InvoiceContext.js";
import { documentPath } from "./paths.js";
import { StatusChip } from "./layout.js";
import { AgendaTable, InvoicePanel, DetailHeading, TabContent, InvoiceFacts } from "./Agendas.styles.js";

const tabs = ["Faktura", "Položky faktury", "Zaúčtování", "Úhrady"];
const Badge = memo(function Badge({ status }: { status: PaymentStatus }) {
  return <StatusChip className={status} label={statuses[status]} size="small" />;
});
export function DataTable({ labels, children, count }: { labels: ReactNode[]; children: ReactNode; count: number }) {
  return (
    <TableContainer>
      <AgendaTable>
        <TableHead>
          <TableRow>
            {labels.map((label, index) => (
              <TableCell key={index}>{label}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {count ? (
            children
          ) : (
            <TableRow>
              <TableCell className="empty" colSpan={labels.length}>
                Žádné záznamy
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </AgendaTable>
    </TableContainer>
  );
}

type OrdinaryInvoice = Invoice | ReceivedInvoice;

function fact(name: string, value: ReactNode) {
  return (
    <div>
      <span>{name}</span>
      <b>{value}</b>
    </div>
  );
}

function InvoiceSummary({ invoice, children }: { invoice: OrdinaryInvoice; children?: ReactNode }) {
  const received = "supplier" in invoice;
  const party = received ? invoice.supplier : invoice.buyer;
  const company = received ? invoice.recipient : invoice.issuer;
  const hasSymbols = invoice.variableSymbol || invoice.constantSymbol || invoice.specificSymbol;
  const total = invoiceTotal(invoice);
  return (
    <>
      <InvoiceFacts className="facts">
        <div className="party">
          <span>{received ? "Dodavatel" : "Odběratel"}</span>
          <strong>{party.name}</strong>
          <div>{party.seat}</div>
          {party.ico && <div>IČO {party.ico}</div>}
          {party.dic && <div>DIČ {party.dic}</div>}
          {received && (
            <div>
              Doklad dodavatele <b>{invoice.document}</b>
            </div>
          )}
        </div>
        <div>
          {fact("Vystaveno", date(invoice.issuedOn))}
          {received && fact("Přijato", date(invoice.receivedOn))}
          {fact(invoice.rate === null ? "Datum plnění" : "DUZP", date(invoice.suppliedOn))}
          {fact("Účetní případ", date(invoice.accountingDate ?? invoice.suppliedOn))}
          {invoice.vatControlStatementDate && fact("Datum KH DPH", date(invoice.vatControlStatementDate))}
          {fact("Splatnost", date(invoice.dueOn))}
        </div>
        <div>
          {invoice.vatClassification && fact("Členění DPH", <span title={classificationLabel(invoice.vatClassification)}>{invoice.vatClassification}</span>)}
          {invoice.rate === null ? (
            fact("Fakturace", "Bez DPH")
          ) : (
            invoiceTaxBreakdown(invoice).map((tax) => (
              <div className="tax-group" key={tax.rate}>
                {fact(invoice.rate === "mixed" ? "Základ " + tax.rate + " %" : "Základ daně", money(tax.net) + " Kč")}
                {fact("DPH " + tax.rate + " %" + (received && tax.rate && invoice.supplierVat?.[tax.rate] ? " dle dokladu" : ""), money(tax.vat) + " Kč")}
              </div>
            ))
          )}
          {invoice.tax.gross !== total && fact(received ? "Podle položek" : "Před zaokrouhlením", money(invoice.tax.gross) + " Kč")}
          {fact("Celkem", money(total) + " Kč")}
        </div>
        <div className="payment">
          {invoice.paymentMethod && fact("Úhrada", paymentMethods[invoice.paymentMethod])}
          {invoice.variableSymbol && fact("VS", invoice.variableSymbol)}
          {invoice.constantSymbol && fact("KS", invoice.constantSymbol)}
          {invoice.specificSymbol && fact("SS", invoice.specificSymbol)}
          {invoice.bankAccount && fact("Účet", invoice.bankAccount)}
          {children}
          {!children && !invoice.paymentMethod && !hasSymbols && !invoice.bankAccount && (
            <span>Bez platebních údajů</span>
          )}
          {received && invoice.postingPreset && fact("Předkontace", <PresetName preset={invoice.postingPreset} />)}
        </div>
      </InvoiceFacts>
      <div className="issuer-registration">
        {received ? "Odběratel" : "Dodavatel"} · <strong>{company.name}</strong> · {company.seat} · IČO {company.ico}
        {company.dic && " · DIČ " + company.dic}
        {!received && company.registry && <div>{documentRegistration.run(company.registry)}</div>}
      </div>
      {invoice.note && (
        <div className="internal-note">
          <b>Interní poznámka</b> · {invoice.note}
        </div>
      )}
    </>
  );
}

function InvoiceLines({ invoice }: { invoice: OrdinaryInvoice }) {
  const issued = "items" in invoice;
  // The supplier's VAT is calculated per rate. Only issued lines have an individual tax amount.
  const lines = issued ? invoice.items : (invoice.lines ?? []);
  const taxable = invoice.rate !== null;
  const showPresets = (!issued || !invoice.entry) && (!!invoice.postingPreset || lines.some((line) => line.postingPreset));
  const showClassification = !!invoice.vatClassification || lines.some((line) => line.vatClassification);
  if (!lines.length) return null;
  return (
    <DataTable
      labels={[
        "Položka",
        ...(showPresets ? ["Předkontace"] : []),
        ...(showClassification ? ["Členění DPH"] : []),
        "Množství",
        "Jedn. cena",
        ...(taxable ? ["Základ", "DPH %"] : []),
        ...(taxable && issued ? ["DPH"] : []),
        ...(issued || !taxable ? ["Celkem v Kč"] : []),
      ]}
      count={lines.length}
    >
      {lines.map((item, index) => {
        const tax = "tax" in item ? item.tax : undefined;
        const preset = item.postingPreset ?? invoice.postingPreset;
        const classification = effectiveVatClassification(invoice, item);
        const net = "tax" in item ? item.tax.net : purchaseNet([item]);
        const rate = tax?.rate ?? item.rate ?? invoice.rate;
        return (
          <TableRow key={index}>
            <TableCell className="description">
              {item.description}
              {item.productCode && <small>{item.productCode}</small>}
            </TableCell>
            {showPresets && <TableCell>{preset ? <PresetName preset={preset} /> : "—"}</TableCell>}
            {showClassification && (
              <TableCell title={classification && classificationLabel(classification)}>
                {classification}
              </TableCell>
            )}
            <TableCell>
              {String(item.quantity).replace(".", ",")} {item.unit}
            </TableCell>
            <TableCell>{money(czk(minor(item.unitNet)))}</TableCell>
            {taxable && (
              <>
                <TableCell>{money(net)}</TableCell>
                <TableCell>{rate} %</TableCell>
                {tax && <TableCell>{money(tax.vat)}</TableCell>}
              </>
            )}
            {(issued || !taxable) && <TableCell>{money(tax?.gross ?? net)}</TableCell>}
          </TableRow>
        );
      })}
    </DataTable>
  );
}

export function ReceivedDetail({ invoice, root, write }: { invoice: ReceivedInvoice; root: string; write: boolean }) {
  const [tab, select] = useState(0);
  return (
    <InvoicePanel variant="outlined">
      <DetailHeading>
        <div className="record">
          <ReceiptIcon color="success" fontSize="small" />
          {invoice.number}
          <InvoiceActions invoice={invoice} root={root} write={write} />
        </div>
        <Tabs value={tab} onChange={(_, next) => select(next)} aria-label="Detail faktury">
          <Tab label={tabs[0]} />
          {!!invoice.lines?.length && <Tab label={tabs[1]} />}
        </Tabs>
      </DetailHeading>
      <TabContent role="tabpanel">
        {tab === 0 ? (
          <>
            <InvoiceSummary invoice={invoice} />
            {!invoice.lines?.length && <div className="issuer-registration">{invoice.description}</div>}
          </>
        ) : (
          <InvoiceLines invoice={invoice} />
        )}
      </TabContent>
      {tab === 0 && (
        <>
          <div className="files">
            <Files source={invoice.id} />
          </div>
          <InvoiceContext invoice={invoice} />
        </>
      )}
    </InvoicePanel>
  );
}

function PresetName({ preset }: { preset: PostingPresetRef }) {
  const { scope, workspace } = useOutletContext<Context>();
  const current = workspace.documents.postingPresets?.find((p) => p.id === preset.id && p.revision === preset.revision);
  const { currentData, isFetching } = api.usePostingPresetHistoryQuery(
    { scope, id: preset.id }, { skip: !!current },
  );
  const original = current ?? currentData?.find((change) => change.after?.revision === preset.revision)?.after;
  return original?.name ?? (isFetching ? "…" : "Předkontace nedostupná");
}

export const Detail = memo(function Detail({
  root,
  row,
  pendingPosting,
  write,
  tab,
}: {
  root: string;
  row: Receivable;
  pendingPosting: boolean;
  write: boolean;
  tab: number;
}) {
  const { invoice: i, remaining, receipts, status } = row;
  const { entry } = i;
  const entries = tab === 2 ? pairs(i) : [];
  const hasItems = entries.some((p) => p.items.length);
  const { hash } = useLocation();
  const payment = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    payment.current?.scrollIntoView({ block: "nearest" });
  }, [tab, hash]);
  return (
    <InvoicePanel variant="outlined">
      <DetailHeading>
        <div className="record">
          <ReceiptIcon color="primary" fontSize="small" />
          {i.number}
          <Badge status={status} />
          <InvoiceActions invoice={i} root={root} write={write} />
        </div>
        <Tabs value={tab} variant="scrollable" scrollButtons="auto" aria-label="Detail faktury">
          {tabs.map((name, n) => (
            <Tab
              data-tab={n}
              key={name}
              label={name}
              component={RouterLink}
              to={documentPath(root, "invoice", i.id, n)}
            />
          ))}
        </Tabs>
      </DetailHeading>
      <TabContent role="tabpanel">
        {tab === 0 && (
          <InvoiceSummary invoice={i}>
            <div className="balance">
              <span>Zbývá uhradit</span>
              <strong>{money(remaining)} Kč</strong>
              {(!write || status === "paid") && <Badge status={status} />}
            </div>
          </InvoiceSummary>
        )}
        {tab === 1 && <InvoiceLines invoice={i} />}
        {tab === 2 && !entry && (
          <Typography role="status" variant="body2" color="text.secondary" align="center" sx={{ py: 6 }}>
            {pendingPosting ? "Čeká na zaúčtování" : "Bez účetního zápisu"}
          </Typography>
        )}
        {tab === 2 && entry && (
          <DataTable labels={["Datum", "Doklad", ...(hasItems ? ["Položka", "Předkontace"] : []), "Má dáti", "Dal", "Částka v Kč"]} count={entries.length}>
            {entries.map((p, n) => {
              const item = i.items?.[p.items[0]];
              const preset = item?.postingPreset ?? i.postingPreset;
              return (
                <TableRow key={n}>
                  <TableCell>{date(entry.date)}</TableCell>
                  <TableCell>{i.number}</TableCell>
                  {hasItems && (
                    <>
                      <TableCell className="description">
                        {item ? `${p.items[0] + 1}. ${item.description}` : "Zaokrouhlení"}
                        {p.kind === "outputVat" && item && <small>DPH {item.tax.rate} %</small>}
                      </TableCell>
                      <TableCell>{item && preset ? <PresetName preset={preset} /> : "Automaticky"}</TableCell>
                    </>
                  )}
                  <TableCell>{p.debit}</TableCell>
                  <TableCell>{p.credit}</TableCell>
                  <TableCell>{money(p.amount)}</TableCell>
                </TableRow>
              );
            })}
          </DataTable>
        )}
        {tab === 3 && (
          <DataTable labels={["Datum", "Číslo úhrady", "Bankovní účet", "Uhrazeno v Kč"]} count={receipts.length}>
            {receipts.map((r) => {
              const selected = hash === "#" + encodeURIComponent(r.id);
              return (
                <TableRow key={r.id} ref={selected ? payment : undefined} selected={selected}>
                  <TableCell>{date(r.creditedOn)}</TableCell>
                  <TableCell>{r.reference}</TableCell>
                  <TableCell title={r.bankAccountSnapshot?.label}>{r.bankAccountSnapshot?.number ?? "—"}</TableCell>
                  <TableCell>{money(r.amount)}</TableCell>
                </TableRow>
              );
            })}
          </DataTable>
        )}
      </TabContent>
      {tab === 0 && <InvoiceContext invoice={i} />}
    </InvoicePanel>
  );
});
