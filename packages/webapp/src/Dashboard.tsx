import { memo, useMemo } from "react";
import { Button, Paper } from "@mui/material";
import Add from "@mui/icons-material/Add";
import Arrow from "@mui/icons-material/ArrowForward";
import Issued from "@mui/icons-material/DescriptionOutlined";
import Received from "@mui/icons-material/MoveToInboxOutlined";
import Paid from "@mui/icons-material/CheckCircleOutline";
import Open from "@mui/icons-material/Schedule";
import { Link } from "react-router";
import type { Workspace } from "@open-accounting/cloud";
import { needsDeclaration, periodAt, profile, receivables, totals } from "@open-accounting/ontology";
import { regimeLabel, vatLabel } from "./RegimeForm.js";
import { money, date } from "./display.js";
import { agendaPath, documentPath, pages } from "./paths.js";
import { RecentPanel, DashboardContent, SummaryCards, RecentLists } from "./Dashboard.styles.js";

type Recent = { id: string; number: string; name: string; day: string; amount: string };
function RecentInvoices({
  root,
  page,
  items,
  write,
}: {
  root: string;
  page: "invoice" | "purchase";
  items: Recent[];
  write: boolean;
}) {
  const issued = page === "invoice";
  const list = agendaPath(root, page);
  const Icon = issued ? Issued : Received;
  const recent = items.sort((a, b) => b.day.localeCompare(a.day)).slice(0, 5);
  return (
    <RecentPanel variant="outlined">
      <div className="recent-heading">
        <Link to={list}>
          <h2>{pages[page]}</h2>
          <Arrow fontSize="small" />
        </Link>
        {write && (
          <Button
            component={Link}
            to={list + "/new"}
            state={{ overlay: true }}
            variant={issued ? "contained" : "outlined"}
            data-action={issued ? "issue" : "receive"}
            startIcon={<Add />}
          >
            {issued ? "Vystavit" : "Přijmout"}
          </Button>
        )}
      </div>
      {!recent.length ? (
        <div className="recent-empty">
          <Icon />
          <b>{issued ? "Zatím jste nevystavili žádnou fakturu." : "Zatím nemáte žádné přijaté faktury."}</b>
          <Link to={list}>Otevřít agendu</Link>
        </div>
      ) : (
        recent.map((item) => (
          <Link className="recent-row" key={item.id} to={documentPath(root, page, item.id)}>
            <span>
              <b>{item.name}</b>
              <small>
                {item.number} · {date(item.day)}
              </small>
            </span>
            <strong>{money(item.amount)} Kč</strong>
          </Link>
        ))
      )}
    </RecentPanel>
  );
}

export const Dashboard = memo(function Dashboard({
  root,
  workspace,
  today,
}: {
  root: string;
  workspace: Workspace;
  today: string;
}) {
  const { book, role } = workspace;
  const period = periodAt(
    book.company,
    today < profile.from ? profile.from : today > profile.through ? profile.through : today,
  );
  const incomplete = needsDeclaration(book.company);
  const amounts = useMemo(() => totals.run(receivables.run(book, today)), [book, today]);
  const cards = [
    { label: "Fakturováno", value: amounts.invoiced, Icon: Issued },
    { label: "Uhrazeno", value: amounts.paid, Icon: Paid },
    { label: "Zbývá uhradit", value: amounts.open, Icon: Open },
  ];
  return (
    <DashboardContent className="dashboard">
      <div className="subject-summary">
        <span>
          <b>{regimeLabel[period.regime]}</b> · {vatLabel[period.vatStatus]}
          {period.from === null && book.company.vatReview && !book.company.vatReview.confirmedFor && " (předvyplněno)"}
          {period.flatTax && " · Paušální daň"}
          {period.expenseMethod === "percentage" && " · Výdajový paušál"}
          {period.expenseMethod === "actual" && " · Skutečné výdaje"}
        </span>
        {role === "owner" && (
          <Button component={Link} data-action="registration"
            to={root + (book.company.registry ? "/settings/registration" : "/settings/registration/complete")}>
            {book.company.registry ? "Údaje o zápisu" : "Doplnit zápis"}
          </Button>
        )}
        {role === "owner" && (
          <Button component={Link} to={root + "/settings/vat"} data-action="vat-settings">
            Vztah k DPH
          </Button>
        )}
        {incomplete && role === "owner" && (
          <Button component={Link} to={root + "/settings"} data-action="declare">
            {period.regime === "undecided" ? "Doplnit evidenci" : "Doplnit výdaje"}
          </Button>
        )}
      </div>
      <SummaryCards aria-label="Souhrn vydaných faktur" className="dashboard-summary">
        {cards.map(({ label, value, Icon }) => (
          <Paper variant="outlined" key={label} component={Link} to={agendaPath(root, "invoice")}>
            <Icon />
            <div>
              <span>{label}</span>
              <strong>{money(value)} Kč</strong>
            </div>
          </Paper>
        ))}
      </SummaryCards>
      <RecentLists>
        <RecentInvoices
          root={root}
          page="invoice"
          write={role !== "reader"}
          items={book.invoices.map((i) => ({
            id: i.id,
            number: i.number,
            day: i.issuedOn,
            name: i.buyer.name,
            amount: i.claim.original,
          }))}
        />
        <RecentInvoices
          root={root}
          page="purchase"
          write={role !== "reader"}
          items={(book.purchases ?? []).map((i) => ({
            id: i.id,
            number: i.number,
            day: i.receivedOn,
            name: i.supplier.name,
            amount: i.tax.gross,
          }))}
        />
      </RecentLists>
    </DashboardContent>
  );
});
