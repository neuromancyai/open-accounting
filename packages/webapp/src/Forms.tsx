import { useState } from "react";
import { TextField } from "@mui/material";
import { calculateVat, law, type Receivable } from "@open-accounting/ontology";
import { errorText } from "./messages.js";
import { money } from "./display.js";
import { styled } from "@mui/material/styles";

const Calculation = styled("output")({
  "& > div > div": { display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", padding: "4px 0" },
  fontSize: 14,
  "& > div": { display: "block", padding: 14, fontSize: 14, background: "#f4f4fd", borderRadius: 8 },
  "& > div + div": { marginTop: 12 },
});

const shrink = { inputLabel: { shrink: true } };
export const value = (f: FormData, key: string) => String(f.get(key) ?? "").trim();
export const decimal = (s: string) => s.replace(/\s/g, "").replace(",", ".");

export function Calculator({ date }: { date: string }) {
  const [amount, setAmount] = useState("112,00");
  return (
    <>
      <TextField
        label="Částka v Kč"
        name="amount"
        autoFocus
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        slotProps={{ htmlInput: { inputMode: "decimal" } }}
      />
      <Calculation>
        {(["net", "gross"] as const).map((basis) => (
          <div key={basis}>
            <strong>{basis === "net" ? "Z částky bez DPH" : "Z částky včetně DPH"}</strong>
            {([12, 21] as const).map((rate) => {
              try {
                const t = calculateVat.run(decimal(amount), basis, rate, date);
                return (
                  <div key={rate}>
                    DPH {rate} % · {money(t.vat)} Kč
                    <b>
                      {basis === "net" ? "Celkem" : "Základ"} {money(basis === "net" ? t.gross : t.net)} Kč
                    </b>
                  </div>
                );
              } catch (e) {
                return rate === 12 ? <div key={rate}>{errorText(e)}</div> : null;
              }
            })}
          </div>
        ))}
      </Calculation>
      <a target="_blank" rel="noopener" href={law.calculation.section}>
        § 37 zákona o DPH
      </a>
    </>
  );
}

export function PaymentFields({ row, date }: { row: Receivable; date: string }) {
  return (
    <>
      <strong>
        {row.invoice.number} · {row.invoice.buyer.name}
      </strong>
      <TextField name="reference" label="Číslo bankovního pohybu" required autoFocus />
      <TextField name="creditedOn" label="Datum platby" type="date" slotProps={shrink} defaultValue={date} required />
      <TextField name="statementOn" label="Datum výpisu" type="date" slotProps={shrink} />
      <TextField
        name="amount"
        label="Uhradit v Kč"
        required
        defaultValue={money(row.remaining)}
        slotProps={{ htmlInput: { inputMode: "decimal" } }}
      />
    </>
  );
}
