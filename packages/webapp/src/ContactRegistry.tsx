import type { ReactNode } from "react";
import { Tooltip } from "@mui/material";
import Warning from "@mui/icons-material/WarningAmberRounded";
import { styled } from "@mui/material/styles";
import { contactVat, type ContactInput } from "@open-accounting/ontology";
import { date } from "./display.js";

export function vatLabel(contact: Pick<ContactInput, "registry" | "vatPayer" | "vatUnreliable">) {
  const { vatPayer, vatUnreliable } = contactVat(contact);
  const type = contact.registry?.vat?.type;
  if (vatPayer && type === "vat-group") return vatUnreliable ? "Nespolehlivá skupina DPH" : "Skupina DPH";
  if (vatPayer) return vatUnreliable ? "Nespolehlivý plátce DPH" : "Plátce DPH";
  if (vatUnreliable) return "Nespolehlivá osoba pro DPH";
  if (type === "identified-person") return "Identifikovaná osoba";
  if (vatPayer === false) return "Neplátce DPH";
  if (type === "not-found") return "DIČ nenalezeno v registru DPH";
}

const Name = styled("span")({
  display: "flex",
  alignItems: "center",
  gap: 6,
  '& [role="img"]': { display: "inline-flex", flexShrink: 0, fontSize: 16, color: "#ab6300" },
});

export function ContactName({ contact, children }: { contact: ContactInput; children?: ReactNode }) {
  const name = children ?? contact.name;
  if (!contactVat(contact).vatUnreliable) return <>{name}</>;
  return (
    <Name>
      {name}
      <Tooltip title="Nespolehlivý pro DPH" arrow>
        <span role="img" aria-label="Nespolehlivý pro DPH" tabIndex={0}>
          <Warning fontSize="inherit" />
        </span>
      </Tooltip>
    </Name>
  );
}

export function VatSummary({ contact }: { contact: ContactInput }) {
  const { vatPayer } = contactVat(contact);
  const vat = contact.registry?.vat;
  const label = vatLabel(contact) ?? "Stav registrace k DPH není znám";
  const title = vat ? `${label} · Registr DPH · ${date(vat.generatedOn)}` : label;
  return <span title={title}>{vatPayer === undefined ? "—" : vatPayer ? "Plátce" : "Neplátce"}</span>;
}
