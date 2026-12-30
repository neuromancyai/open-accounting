import { styled } from "@mui/material/styles";
import Description from "@mui/icons-material/DescriptionOutlined";
import Contact from "@mui/icons-material/PersonOutline";
import Bank from "@mui/icons-material/AccountBalanceOutlined";
import { Link, useOutletContext } from "react-router";
import { invoiceProgress, type Invoice, type ReceivedInvoice } from "@open-accounting/ontology";
import type { Context } from "./Workspace.js";
import { border, theme } from "./theme.js";

const Footer = styled("div")({
  borderTop: border,
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: "8px 18px",
  padding: "12px 20px",
  fontSize: 13,
  color: theme.palette.text.secondary,
  "& .progress": { flex: "1 1 270px" },
  "& b": { fontWeight: 600, color: theme.palette.text.primary },
  "& a, & .account": { display: "inline-flex", alignItems: "center", gap: 6, overflowWrap: "anywhere" },
  "& svg": { fontSize: 17 },
});

export function InvoiceContext({ invoice }: { invoice: Invoice | ReceivedInvoice }) {
  const { root, workspace } = useOutletContext<Context>();
  const received = "supplier" in invoice;
  const partner = received ? invoice.supplier : invoice.buyer;
  const contactPath = partner.contactId && partner.contactRevision
    ? root + "/contacts?contact=" + partner.contactId + "&record=" + encodeURIComponent(invoice.id)
    : undefined;
  const account = invoice.bankAccountSnapshot;
  const accountPath = received ? contactPath : undefined;
  const accountLabel = account?.label || (received ? "Účet dodavatele" : "Účet firmy");
  const progress = invoiceProgress(workspace.book.company, invoice);
  return (
    <Footer>
      <div className="progress">
        {progress.type === "accounting" ? (
          <>
            <b>{progress.posting.type === "posted" ? "Zaúčtováno" : "Čeká na zaúčtování"}</b>
            <div>Chybí potvrzení účetního případu i jeho zaúčtování.</div>
          </>
        ) : (
          <b>{progress.regime === "tax-records" ? "Daňová evidence" : "Evidováno"}</b>
        )}
      </div>
      <Link to={root + "/inbox?record=" + encodeURIComponent(invoice.id)}><Description />Podklady</Link>
      {contactPath && <Link to={contactPath}><Contact />Kontakt</Link>}
      {account && accountPath ? (
        <Link to={accountPath} title={invoice.bankAccount}><Bank />{accountLabel}</Link>
      ) : invoice.bankAccount && (
        <span className="account" title={invoice.bankAccount}><Bank />{account ? accountLabel : invoice.bankAccountId ? "Dříve propojený účet" : "Účet bez vazby"}</span>
      )}
    </Footer>
  );
}
