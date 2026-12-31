import { styled } from "@mui/material/styles";
import type { ReactNode } from "react";
import {
  czk, periodAt, purchaseAmounts, purchaseNet, purchaseTax, saleAmounts, type Book, type Invoice, type Sale,
} from "@open-accounting/ontology";
import { invoiceItems } from "./documentForm.js";
import { money } from "./display.js";
import { tableHeaderBackground } from "./theme.js";

export type Totals = { tax: Invoice["tax"]; total: string; difference: bigint };

// Skip an unpriced row while typing. The complete form is always used to preview or save.
export function invoiceTotals(book: Book, data: FormData, received: boolean): Totals | undefined {
  const { rate, lines, items } = invoiceItems(data, true);
  if (!lines.length) return;
  const suppliedOn = String(data.get("suppliedOn"));
  if (received) {
    return purchaseAmounts(purchaseTax({ rate, lines, net: purchaseNet(lines), suppliedOn }));
  }
  return saleAmounts(items, rate, suppliedOn, data.get("precision") as Sale["precision"], periodAt(book.company, suppliedOn).vatStatus);
}

const Summary = styled("div")(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: "8px 26px",
  borderRadius: 9,
  background: tableHeaderBackground,
  padding: "12px 16px",
  fontVariantNumeric: "tabular-nums",
  "& div": { minWidth: 0, overflowWrap: "anywhere" },
  "& small": { display: "block", fontSize: 12, marginBottom: 2 },
  "& strong": { fontSize: 14, fontWeight: 600 },
  "& .total": { marginLeft: "auto", textAlign: "right" },
  "& .total strong": { fontSize: 19, lineHeight: "21px", fontWeight: 700, color: theme.palette.primary.main },
  "@container (max-width: 580px)": {
    gap: "8px 16px",
    padding: "10px 12px",
    "& .total": { flex: "1 0 100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 },
  },
}));

export function InvoiceTotals({ totals, taxable, adjust }: { totals?: Totals | null; taxable: boolean; adjust?: ReactNode }) {
  const tax = totals?.tax;
  const difference = totals?.difference ?? 0n;
  const parts = tax?.rate === "mixed" ? tax.breakdown : [tax];
  const format = (amount?: string) => totals === null ? "—" : money(amount ?? "0.00") + " Kč";
  return (
    <Summary aria-label="Souhrn faktury" aria-live="polite">
      {taxable && (
        <>
          <div><small>Základ daně</small><strong>{format(tax?.net)}</strong></div>
          {parts.map((part) => (
            <div key={part?.rate ?? "vat"}>
              <small>DPH{part?.rate && " " + part.rate + " %"}</small>
              <strong>{format(part?.vat)}</strong>
            </div>
          ))}
        </>
      )}
      {difference !== 0n && (
        <div>
          <small>{adjust ? "Rozdíl" : "Zaokrouhlení"}</small>
          <strong>{difference < 0n ? "−" : "+"}{format(czk(difference < 0n ? -difference : difference))}</strong>
        </div>
      )}
      <div className="total"><small>Celkem k úhradě</small><strong>{format(totals?.total)}</strong></div>
      {adjust}
    </Summary>
  );
}
