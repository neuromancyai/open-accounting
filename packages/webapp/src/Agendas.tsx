import { InvoicePreview } from "./InvoicePreview.js";

import { memo, useState, type ReactNode } from "react";
import {
  Button,
  Tab,
  Tabs,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
} from "@mui/material";
import ReceiptIcon from "@mui/icons-material/DescriptionOutlined";
import WalletIcon from "@mui/icons-material/AccountBalanceWalletOutlined";

import {
  czk,
  documentRegistration,
  invoiceTaxBreakdown,
  minor,
  purchaseNet,
  type Invoice,
  type InvoiceTaxPart,
  type PaymentStatus,
  type PurchaseLine,
  type Receivable,
  type ReceivedInvoice,
} from "@open-accounting/ontology";
import { date, money, pairs, statuses } from "./display.js";
import { Link as RouterLink } from "react-router";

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

function fact(name: string, value: string) {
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
  const total = received ? invoice.tax.gross : invoice.claim.original;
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
          {fact("Splatnost", date(invoice.dueOn))}
        </div>
        <div>
          {invoice.rate === null ? (
            fact("Fakturace", "Bez DPH")
          ) : (
            invoiceTaxBreakdown(invoice).map((tax) => (
              <div className="tax-group" key={tax.rate}>
                {fact(invoice.rate === "mixed" ? "Základ " + tax.rate + " %" : "Základ daně", money(tax.net) + " Kč")}
                {fact("DPH " + tax.rate + " %", money(tax.vat) + " Kč")}
              </div>
            ))
          )}
          {invoice.tax.gross !== total && fact("Před zaokrouhlením", money(invoice.tax.gross) + " Kč")}
          {fact("Celkem", money(total) + " Kč")}
        </div>
        <div className="payment">
          {invoice.paymentMethod && fact("Úhrada", paymentMethods[invoice.paymentMethod])}
          {invoice.variableSymbol && fact("VS", invoice.variableSymbol)}
          {invoice.bankAccount && fact("Účet", invoice.bankAccount)}
          {children}
          {!children && !invoice.paymentMethod && !invoice.variableSymbol && !invoice.bankAccount && (
            <span>Bez platebních údajů</span>
          )}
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
  const lines: (PurchaseLine & { tax?: InvoiceTaxPart })[] = issued ? invoice.items : (invoice.lines ?? []);
  const taxable = invoice.rate !== null;
  if (!lines.length) return null;
  return (
    <DataTable
      labels={[
        "Položka",
        "Množství",
        "Jedn. cena",
        ...(taxable ? ["Základ", "DPH %"] : []),
        ...(taxable && issued ? ["DPH"] : []),
        ...(issued || !taxable ? ["Celkem v Kč"] : []),
      ]}
      count={lines.length}
    >
      {lines.map((item, index) => {
        const { tax } = item;
        const net = tax?.net ?? purchaseNet([item]);
        const rate = tax?.rate ?? item.rate ?? invoice.rate;
        return (
          <TableRow key={index}>
            <TableCell className="description">
              {item.description}
              {item.productCode && <small>{item.productCode}</small>}
            </TableCell>
            <TableCell>
              {item.quantity} {item.unit}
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
          {write && typeof invoice.rate === "number" && (
            <Button
              size="small"
              component={RouterLink}
              state={{ overlay: true }}
              to={root + "/invoices/received/new?type=correction&original=" + encodeURIComponent(invoice.id)}
            >
              Opravit
            </Button>
          )}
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

export const Detail = memo(function Detail({
  root,
  row,
  write,
  tab,
}: {
  root: string;
  row: Receivable;
  write: boolean;
  tab: number;
}) {
  const { invoice: i, remaining, receipts, status } = row;

  const entries = tab === 2 ? pairs(i) : [];
  return (
    <InvoicePanel variant="outlined">
      <DetailHeading>
        <div className="record">
          <ReceiptIcon color="primary" fontSize="small" />
          {i.number}
          <Badge status={status} />
          <InvoicePreview invoice={i} remaining={remaining} />
          {write && typeof i.rate === "number" && (
            <Button
              size="small"
              component={RouterLink}
              state={{ overlay: true }}
              to={root + "/invoices/issued/new?type=correction&original=" + encodeURIComponent(i.id)}
            >
              Opravit
            </Button>
          )}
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
              {write && status !== "paid" ? (
                <Button
                  data-action="pay"
                  className="tinted"
                  startIcon={<WalletIcon />}
                  component={RouterLink}
                  to={documentPath(root, "invoice", i.id) + "/payments/new"}
                  state={{ overlay: true }}
                >
                  Přidat úhradu
                </Button>
              ) : (
                <Badge status={status} />
              )}
            </div>
          </InvoiceSummary>
        )}
        {tab === 1 && <InvoiceLines invoice={i} />}
        {tab === 2 && (
          <DataTable labels={["Datum", "Doklad", "Má dáti", "Dal", "Částka v Kč"]} count={entries.length}>
            {entries.map((p, n) => (
              <TableRow key={n}>
                <TableCell>{date(i.entry.date)}</TableCell>
                <TableCell>{i.number}</TableCell>
                <TableCell>{p.debit}</TableCell>
                <TableCell>{p.credit}</TableCell>
                <TableCell>{money(p.amount)}</TableCell>
              </TableRow>
            ))}
          </DataTable>
        )}
        {tab === 3 && (
          <DataTable labels={["Datum", "Číslo úhrady", "Uhrazeno v Kč"]} count={receipts.length}>
            {receipts.map((r) => (
              <TableRow key={r.id}>
                <TableCell>{date(r.creditedOn)}</TableCell>
                <TableCell>{r.reference}</TableCell>
                <TableCell>{money(r.amount)}</TableCell>
              </TableRow>
            ))}
          </DataTable>
        )}
      </TabContent>
      {tab === 0 && <InvoiceContext invoice={i} />}
    </InvoicePanel>
  );
});
