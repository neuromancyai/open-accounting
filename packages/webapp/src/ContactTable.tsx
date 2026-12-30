import { TableCell } from "@mui/material";
import { useNavigate } from "react-router";
import { bankAccountKey, contactVat, type Contact } from "@open-accounting/ontology";
import { RegisterRow, RegisterTable, type RegisterSort } from "./RegisterTable.js";
import { ContactName, VatSummary } from "./ContactRegistry.js";
import { personText } from "./ContactPeople.js";
import { DeleteContact } from "./DeleteContact.js";
import { useWork } from "./WorkSession.js";

const columns = [
  ["name", "Název", "24%"],
  ["ico", "IČO", 104],
  ["dic", "DIČ", 128],
  ["vat", "DPH", 94],
  ["seat", "Sídlo", "auto"],
  ["person", "Kontaktní osoba", "18%"],
] as const;
export type ContactSort = RegisterSort<typeof columns[number][0]>;
const collator = new Intl.Collator("cs", { numeric: true, sensitivity: "base" });

export function contactRows(contacts: Contact[], query: string, { key, direction }: ContactSort) {
  const term = query.trim().toLocaleLowerCase("cs");
  const accountKey = bankAccountKey(term);
  const matches = (text: string) => text.toLocaleLowerCase("cs").includes(term);
  const rows = [];
  for (const contact of contacts) {
    const { ico, dic, name, seat, people, bankAccounts } = contact;
    const match = term && people?.find((person) => matches(personText(person)));
    if (term && !match && !matches([name, ico, dic, seat, contact.email, contact.dataBoxes?.[0]].join(" ")) &&
      !bankAccounts?.some((a) => matches([a.number, a.label].join(" ")) || (accountKey && bankAccountKey(a.number) === accountKey))
    ) continue;
    const person = (match || people?.[0])?.name;
    const { vatPayer } = contactVat(contact);
    rows.push({ contact, ico, dic, name, seat, person, vat: vatPayer === undefined ? "" : vatPayer ? "Plátce" : "Neplátce" });
  }
  return rows.sort((a, b) => {
    const left = a[key], right = b[key];
    if (!left || !right) return Number(!!right) - Number(!!left);
    return collator.compare(left, right) * (direction === "asc" ? 1 : -1);
  });
}

export function ContactTable({ rows, writable, query, sort, onSort }: {
  rows: ReturnType<typeof contactRows>;
  writable: boolean;
  query: string;
  sort: ContactSort;
  onSort: (sort: ContactSort) => void;
}) {
  const navigate = useNavigate();
  const session = useWork();
  const canDelete = writable && !session.id;
  return (
    <RegisterTable
      label="Kontakty"
      columns={columns}
      actionWidth={canDelete ? 56 : undefined}
      sort={sort}
      onSort={onSort}
      empty={rows.length ? undefined : query.trim() ? "Žádná shoda" : "Zatím nemáte žádné kontakty"}
    >
      {rows.map(({ contact, person }) => {
        const { id, ico, dic, name, seat, people = [] } = contact;
        return (
          <RegisterRow key={id} onOpen={() => void navigate("?contact=" + id)}>
            <TableCell>
              <ContactName contact={contact}>
                <span className="truncate" title={name} style={{ fontWeight: 600 }}>{name}</span>
              </ContactName>
            </TableCell>
            <TableCell>{ico || "—"}</TableCell>
            <TableCell>{dic || "—"}</TableCell>
            <TableCell><VatSummary contact={contact} /></TableCell>
            <TableCell><span className="truncate" title={seat}>{seat || "—"}</span></TableCell>
            <TableCell>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }} title={people.map((p) => p.name).join(", ")}>
                <span className="truncate">{person || "—"}</span>
                {people.length > 1 && <small>+{people.length - 1}</small>}
              </div>
            </TableCell>
            {canDelete && (
              <TableCell className="row-actions">
                <DeleteContact contact={contact} />
              </TableCell>
            )}
          </RegisterRow>
        );
      })}
    </RegisterTable>
  );
}
