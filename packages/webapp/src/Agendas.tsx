import { InvoicePreview, type InvoiceLayout } from "./InvoicePreview.js";

import { memo, useMemo, useState, useEffect, useRef, type ReactNode } from "react";
import {
  Button,
  ButtonBase,
  Tab,
  Tabs,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
} from "@mui/material";
import ReceiptIcon from "@mui/icons-material/DescriptionOutlined";
import WalletIcon from "@mui/icons-material/AccountBalanceWalletOutlined";

import {
  documentRegistration,
  incomeRecords,
  journal,
  needsDeclaration,
  type Book,
  type PaymentStatus,
  type Receivable,
} from "@open-accounting/ontology";
import { date, money, pairs, statuses } from "./display.js";
import { Link as RouterLink } from "react-router";

import { documentPath, type Page } from "./paths.js";
import { StatusChip, Tools } from "./layout.js";
import { AgendaTable, InvoicePanel, DetailHeading, TabContent, InvoiceFacts, RegisterPanel } from "./Agendas.styles.js";

const tabs = ["Doklad", "Položky faktury", "Zaúčtování", "Likvidace"];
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
function Link({ root, id, label, bank = false }: { root: string; id: string; label: string; bank?: boolean }) {
  return (
    <ButtonBase
      className="number"
      data-bank={bank ? id : undefined}
      data-open={!bank ? id : undefined}
      component={RouterLink}
      to={documentPath(root, bank ? "bank" : "invoice", id)}
    >
      {label}
    </ButtonBase>
  );
}

export const Detail = memo(function Detail({
  root,
  row,
  layout,
  write,
  tab,
}: {
  root: string;
  row: Receivable;
  layout: InvoiceLayout;
  write: boolean;
  tab: number;
}) {
  const { invoice: i, remaining, receipts, status } = row;

  const label = (name: string, value: string) => (
    <div>
      <span>{name}</span>
      <b>{value}</b>
    </div>
  );
  const entries = tab === 2 ? pairs(i) : [];
  return (
    <InvoicePanel variant="outlined">
      <DetailHeading>
        <div className="record">
          <ReceiptIcon color="primary" fontSize="small" />
          {i.number}
          <Badge status={status} />
          <InvoicePreview invoice={i} layout={layout} />
          <Button size="small" component={RouterLink} to={root + "/inbox?record=" + encodeURIComponent(i.id)}>
            Podklady
          </Button>
          {write && i.rate !== null && (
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
          <InvoiceFacts className="facts">
            <div className="party">
              <span>Odběratel</span>
              <strong>{i.buyer.name}</strong>
              <div>{i.buyer.seat}</div>
              {i.buyer.ico && <div>IČO {i.buyer.ico}</div>}
              {i.buyer.dic && <div>DIČ &nbsp; {i.buyer.dic}</div>}
            </div>
            <div>
              {label("Vystaveno", date(i.issuedOn))}
              {label(i.rate === null ? "Datum plnění" : "Zdanitelné plnění", date(i.suppliedOn))}
              {label("Splatnost", date(i.dueOn))}
              {i.variableSymbol && label("VS", i.variableSymbol)}
              {i.bankAccount && label("Účet", i.bankAccount)}
            </div>
            <div>
              {i.rate === null ? (
                label("Fakturace", "Bez DPH")
              ) : (
                <>
                  {label("Základ daně", money(i.tax.net) + " Kč")}
                  {label(`DPH ${i.rate} %`, money(i.tax.vat) + " Kč")}
                  {i.tax.gross !== i.claim.original && label("Včetně DPH", money(i.tax.gross) + " Kč")}
                </>
              )}
              {label("Celkem", money(i.claim.original) + " Kč")}
            </div>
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
          </InvoiceFacts>
        )}
        {tab === 0 && i.issuer.registry && (
          <div className="issuer-registration">
            <strong>{i.issuer.name}</strong> · {i.issuer.seat} · IČO {i.issuer.ico}{" "}
            {i.issuer.dic && " · DIČ " + i.issuer.dic}
            <div>{documentRegistration.run(i.issuer.registry)}</div>
          </div>
        )}
        {tab === 1 && (
          <DataTable
            labels={[
              "Položka",
              "Množství",
              "Jedn. cena",
              ...(i.rate === null ? [] : ["Základ", "DPH %", "DPH"]),
              "Celkem v Kč",
            ]}
            count={i.items.length}
          >
            {i.items.map((item, k) => (
              <TableRow key={k}>
                <TableCell>{item.description}</TableCell>
                <TableCell>{item.quantity}</TableCell>
                <TableCell>{money(item.unitNet)}</TableCell>
                {i.rate !== null && (
                  <>
                    <TableCell>{money(item.tax.net)}</TableCell>
                    <TableCell>{i.rate} %</TableCell>
                    <TableCell>{money(item.tax.vat)}</TableCell>
                  </>
                )}
                <TableCell>{money(item.tax.gross)}</TableCell>
              </TableRow>
            ))}
          </DataTable>
        )}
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
          <DataTable labels={["Datum", "Úhrada", "Číslo", "Uhrazeno v Kč"]} count={receipts.length}>
            {receipts.map((r) => (
              <TableRow key={r.id}>
                <TableCell>{date(r.creditedOn)}</TableCell>
                <TableCell>Banka</TableCell>
                <TableCell>
                  <Link root={root} id={r.id} label={r.reference} bank />
                </TableCell>
                <TableCell>{money(r.amount)}</TableCell>
              </TableRow>
            ))}
          </DataTable>
        )}
      </TabContent>
    </InvoicePanel>
  );
});

type ListProps = { book: Book; root: string; query: string; selected: string };
const Other = memo(function Other({ page, ...props }: ListProps & { page: Page }) {
  const { book, root, query, selected } = props;
  const cash = useMemo(() => {
    if (page !== "bank" || needsDeclaration(book.company)) return;
    const records = incomeRecords.run(book);
    if (records.basis !== "accrual") {
      return new Map(records.sales.map((r) => [r.id, r]));
    }
  }, [page, book]);
  const found = (value: string) => value.toLocaleLowerCase("cs").includes(query.toLocaleLowerCase("cs"));
  if (page === "bank") {
    const invoices = new Map(book.invoices.map((i) => [i.id, i.number]));
    const movements = [...book.receipts]
      .sort((a, b) => b.creditedOn.localeCompare(a.creditedOn))
      .filter((r) => found(r.reference + r.invoiceId));
    return (
      <DataTable
        labels={[
          "Datum platby",
          "Datum výpisu",
          "Pohyb",
          "Faktura",
          "Částka v Kč",
          ...(cash ? ["Z toho DPH", "Příjem bez DPH"] : []),
        ]}
        count={movements.length}
      >
        {movements.map((r) => (
          <TableRow key={r.id} className={selected === r.id ? "selected" : ""}>
            <TableCell>{date(r.creditedOn)}</TableCell>
            <TableCell>{r.statementOn ? date(r.statementOn) : "—"}</TableCell>
            <TableCell>
              <Link root={root} bank id={r.id} label={r.reference} />
            </TableCell>
            <TableCell>
              <Link root={root} id={r.invoiceId} label={invoices.get(r.invoiceId) ?? r.invoiceId} />
            </TableCell>
            <TableCell>{money(r.amount)}</TableCell>
            {cash && (
              <>
                <TableCell>{money(cash.get(r.id)!.vat)}</TableCell>
                <TableCell>{money(cash.get(r.id)!.income)}</TableCell>
              </>
            )}
          </TableRow>
        ))}
      </DataTable>
    );
  }
  if (page === "journal") {
    const lines = journal.run(book).flatMap((record) =>
      pairs(record)
        .filter((p) => found([record.id, p.debit, p.credit].join(" ")))
        .map((p) => ({ record, p })),
    );
    return (
      <DataTable labels={["Datum", "Zdroj", "Má dáti", "Dal", "Částka v Kč"]} count={lines.length}>
        {lines.map(({ record: r, p }, n) => (
          <TableRow key={n}>
            <TableCell>{date(r.entry.date)}</TableCell>
            <TableCell>
              <Link root={root} id={r.id} bank={"reference" in r} label={"reference" in r ? r.reference : r.number} />
            </TableCell>
            <TableCell>{p.debit}</TableCell>
            <TableCell>{p.credit}</TableCell>
            <TableCell>{money(p.amount)}</TableCell>
          </TableRow>
        ))}
      </DataTable>
    );
  }
  return null;
});
export const Agendas = memo(function Agendas(props: Omit<ListProps, "query"> & { page: Page }) {
  const [query, search] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === "k" && !document.querySelector("[role=dialog]")) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  return (
    <RegisterPanel variant="outlined" className="register">
      <Tools>
        <TextField
          className="search"
          inputRef={ref}
          type="search"
          placeholder="Hledat…"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <kbd>Ctrl K</kbd>
      </Tools>
      <Other {...props} query={query} />
    </RegisterPanel>
  );
});
