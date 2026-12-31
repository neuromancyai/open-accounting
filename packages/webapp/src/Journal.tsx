import { useMemo, useState } from "react";
import { Badge, Button, FormControlLabel, IconButton, InputAdornment, Switch, TableCell, TextField, Tooltip } from "@mui/material";
import { styled } from "@mui/material/styles";
import InvoiceIcon from "@mui/icons-material/DescriptionOutlined";
import PaymentIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import Clear from "@mui/icons-material/FilterAltOffOutlined";
import Search from "@mui/icons-material/SearchRounded";
import Tune from "@mui/icons-material/TuneRounded";
import { useNavigate, useSearchParams } from "react-router";
import { Amount, czk, journal, minor, readInvoice, type Account, type Book, type Invoice } from "@open-accounting/ontology";
import { RegisterPanel } from "./Agendas.styles.js";
import { RegisterPagination, RegisterRow, RegisterTable } from "./RegisterTable.js";
import { date, money, pairs } from "./display.js";
import { decimal } from "./Forms.js";
import { Tools } from "./layout.js";
import { documentPath } from "./paths.js";
import { border, tableHeaderBackground, theme } from "./theme.js";

const columns = [
  ["date", "Datum", 118],
  ["number", "Doklad", "17%"],
  ["partner", "Partner", "21%"],
  ["description", "Popis", "auto"],
  ["debit", "MD", 86],
  ["credit", "Dal", 86],
  ["amount", "Částka", 164, "right"],
] as const;
const types = { invoice: "Vydaná faktura", payment: "Úhrada" };
const collator = new Intl.Collator("cs", { numeric: true, sensitivity: "base" });
const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function invoiceDescription(invoice: Invoice, credit: Account, items: number[]) {
  if (credit === "outputVat") {
    const rate = items.length ? invoice.items[items[0]].tax.rate : invoice.rate;
    return typeof rate === "number" ? `DPH na výstupu ${rate} %` : "DPH na výstupu";
  }
  if (items.length) return items.map((index) => invoice.items[index].description).join(", ");
  if (credit === "service" || credit === "goods")
    return invoice.items.filter((item) => item.kind === credit).map((item) => item.description).join(", ");
  // Rounding up credits roundingGain, rounding down credits the receivable.
  if (credit === "roundingGain" || credit === "receivable") return "Zaokrouhlení";
  return types.invoice;
}

function journalRows(book: Book, root: string, groupItems: boolean) {
  const invoices = new Map(book.invoices.map((i) => [i.id, readInvoice(i)]));
  return journal.run(book).flatMap((record) => {
    const payment = "reference" in record;
    const invoice = invoices.get(payment ? record.invoiceId : record.id)!;
    const type: keyof typeof types = payment ? "payment" : "invoice";
    const number = payment ? record.reference : invoice.number;
    const partner = invoice.buyer.name;
    const href = payment
      ? documentPath(root, "invoice", invoice.id, 3) + "#" + encodeURIComponent(record.id)
      : documentPath(root, "invoice", invoice.id, 2);
    return pairs(record, groupItems).map(({ debit, credit, amount, kind, items }, index) => {
      const description = payment
        ? "Úhrada faktury " + invoice.number
        : invoiceDescription(invoice, kind, items);
      const text = normalize([number, partner, description, invoice.variableSymbol, debit, credit].join(" "));
      return {
        id: record.entry.id + "/" + index, date: record.entry.date, type, number, partner, description,
        debit, credit, amount: minor(amount), text, href,
      };
    });
  });
}

const Panel = styled(RegisterPanel)({
  containerType: "inline-size",
  "& .filters": {
    flexShrink: 0,
    background: tableHeaderBackground,
    display: "grid",
    rowGap: 14,
    gridTemplateColumns: "minmax(0, 1fr) 174px 174px auto 30px",
    "& .search": { maxWidth: "none" },
    "& .MuiInputLabel-root": { fontSize: 14 },
    "& .MuiInputLabel-shrink": { background: tableHeaderBackground, paddingRight: 3 },
    "& .ranges": { display: "grid", gridColumn: "1 / -1", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "inherit" },
  },
  "& .document": { display: "flex", alignItems: "center", gap: 7, fontWeight: 600 },
  "& .document svg": { fontSize: 17 },
  "& .sum": {
    display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8,
    borderTop: border, padding: "10px 14px", fontSize: 13, fontVariantNumeric: "tabular-nums",
  },
  "& .sum .MuiFormControlLabel-label": { fontSize: 13 },
  "& .sum output": { color: theme.palette.text.secondary, marginLeft: "auto" },
  "& .sum strong": { color: theme.palette.text.primary, marginLeft: 20 },
  "@container (max-width: 840px)": {
    "& .filters": { gridTemplateColumns: "repeat(2, minmax(0, 1fr)) auto 30px" },
    "& .filters .search": { gridColumn: "1 / -1" },
  },
  "@container (max-width: 560px)": {
    "& .filters, & .filters .ranges": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
    "& .filters .search": { gridRow: 1, width: "calc(100% - 78px)" },
    "& .filters .actions": { gridColumn: "2", gridRow: 1, justifySelf: "end", display: "flex", gap: 6 },
    "& .filters .actions .MuiButton-root": { minWidth: 34, width: 34, padding: 5 },
    "& .filters .actions .MuiButton-startIcon": { margin: 0 },
    "& .filters .caption": { display: "none" },
  },
  "& .actions": { display: "contents" },
});

function amountBound(value: string) {
  if (!value.trim()) return undefined;
  const parsed = Amount.safeParse(decimal(value));
  return parsed.success ? minor(parsed.data) : null;
}

const select = { select: { native: true }, inputLabel: { shrink: true } };
const amountInput = { htmlInput: { inputMode: "decimal" as const } };

export function Journal({ book, root }: { book: Book; root: string }) {
  const navigate = useNavigate();
  const [params, update] = useSearchParams();
  const get = (key: string) => params.get(key) ?? "";
  const query = get("q"), account = get("account"), type = get("type");
  const groupItems = get("items") !== "separate";
  const from = get("from"), to = get("to"), min = get("min"), max = get("max");
  const hasRange = !!(from || to || min || max);
  const [expanded, setExpanded] = useState(hasRange);
  const filtered = !!(query || account || type || hasRange);
  const sort = columns.find(([key]) => key === get("sort"))?.[0] ?? "date";
  const direction = get("order") === "desc" ? "desc" : "asc";
  const pageSize = [10, 25, 50, 100].find((size) => size === Number(get("size"))) ?? 25;

  function change(values: Record<string, string>) {
    const next = new URLSearchParams(params);
    next.delete("page");
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    update(next, { replace: true });
  }

  const rows = useMemo(() => journalRows(book, root, groupItems), [book, root, groupItems]);
  const accounts = useMemo(() => [...new Set(rows.flatMap((r) => [r.debit, r.credit]))].sort(), [rows]);
  const lower = amountBound(min), upper = amountBound(max);
  const invalidDate = !!from && !!to && from > to;
  const invalidRange = lower != null && upper != null && lower > upper;
  const matches = useMemo(() => {
    if (invalidDate || invalidRange || lower === null || upper === null) return [];
    const term = normalize(query.trim());
    const result = rows.filter((r) =>
      (!term || r.text.includes(term)) &&
      (!account || r.debit === account || r.credit === account) &&
      (!type || r.type === type) &&
      (!from || r.date >= from) && (!to || r.date <= to) &&
      (lower === undefined || r.amount >= lower) && (upper === undefined || r.amount <= upper),
    );
    return result.sort((a, b) => {
      const byColumn = sort === "amount"
        ? Number(a.amount - b.amount)
        : collator.compare(a[sort], b[sort]);
      return direction === "asc" ? byColumn : -byColumn;
    });
  }, [rows, query, account, type, from, to, lower, upper, invalidDate, invalidRange, sort, direction]);
  const last = Math.max(0, Math.ceil(matches.length / pageSize) - 1);
  const page = Math.min(last, Math.max(0, (parseInt(get("page"), 10) || 1) - 1));
  const start = page * pageSize;
  const total = matches.reduce((sum, row) => sum + row.amount, 0n);
  const empty = invalidDate ? "Zkontrolujte rozsah dat"
    : invalidRange || lower === null || upper === null ? "Zkontrolujte rozsah částek"
    : filtered ? "Žádná shoda" : "Zatím nemáte žádné účetní zápisy";

  return (
    <Panel variant="outlined">
      <Tools className="filters">
        <TextField
          type="search" className="search" placeholder="Číslo dokladu, partner, VS nebo popis"
          value={query} onChange={(e) => change({ q: e.target.value })}
          slotProps={{
            htmlInput: { "aria-label": "Hledat v účetním deníku" },
            input: { startAdornment: (
              <InputAdornment position="start" disablePointerEvents>
                <Search fontSize="small" color="action" />
              </InputAdornment>
            ) },
          }}
        />
        <TextField select label="Typ dokladu" slotProps={select} value={type} onChange={(e) => change({ type: e.target.value })}>
          <option value="">Všechny typy</option>
          {Object.entries(types).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </TextField>
        <TextField select label="Účet MD nebo Dal" slotProps={select} value={account} onChange={(e) => change({ account: e.target.value })}>
          <option value="">Všechny účty</option>
          {accounts.map((code) => <option key={code} value={code}>{code}</option>)}
        </TextField>
        <div className="actions">
          <Button
            startIcon={<Badge variant="dot" color="primary" invisible={!hasRange || expanded}><Tune fontSize="small" /></Badge>}
            aria-label="Datum a částka" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
          >
            <span className="caption">Datum a částka</span>
          </Button>
          <Tooltip title="Zrušit filtry">
            <span>
              <IconButton size="small" disabled={!filtered} aria-label="Zrušit filtry"
                onClick={() => change({ q: "", account: "", type: "", from: "", to: "", min: "", max: "" })}>
                <Clear fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        </div>
        {expanded && (
          <div className="ranges">
            <TextField type="date" label="Datum od" value={from} error={invalidDate} onChange={(e) => change({ from: e.target.value })}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: to } }} />
            <TextField type="date" label="Datum do" value={to} error={invalidDate} onChange={(e) => change({ to: e.target.value })}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: from } }} />
            <TextField label="Částka od (Kč)" value={min} slotProps={amountInput} error={invalidRange || lower === null}
              onChange={(e) => change({ min: e.target.value })} />
            <TextField label="Částka do (Kč)" value={max} slotProps={amountInput} error={invalidRange || upper === null}
              onChange={(e) => change({ max: e.target.value })} />
          </div>
        )}
      </Tools>
      <RegisterTable
        key={page + "/" + pageSize}
        label="Účetní deník" columns={columns} minWidth={940}
        sort={{ key: sort, direction }}
        onSort={({ key, direction }) => change({ sort: key, order: direction })}
        empty={matches.length ? undefined : empty}
      >
        {matches.slice(start, start + pageSize).map((row) => (
          <RegisterRow key={row.id} onOpen={() => void navigate(row.href)}>
            <TableCell>{date(row.date)}</TableCell>
            <TableCell>
              <div className="document" title={types[row.type] + " · " + row.number}>
                {row.type === "payment"
                  ? <PaymentIcon color="success" titleAccess={types.payment} />
                  : <InvoiceIcon color="primary" titleAccess={types.invoice} />}
                <span className="truncate">{row.number}</span>
              </div>
            </TableCell>
            <TableCell><span className="truncate" title={row.partner}>{row.partner}</span></TableCell>
            <TableCell><span className="truncate" title={row.description}>{row.description}</span></TableCell>
            <TableCell>{row.debit}</TableCell>
            <TableCell>{row.credit}</TableCell>
            <TableCell align="right">{money(czk(row.amount))} Kč</TableCell>
          </RegisterRow>
        ))}
      </RegisterTable>
      {rows.length > 0 && (
        <div className="sum">
          <FormControlLabel
            label="Sloučit položky"
            control={<Switch size="small" checked={groupItems} onChange={(_, on) => change({ items: on ? "" : "separate" })} />}
          />
          {matches.length > 0 && <output>Součet zápisů<strong>{money(czk(total))} Kč</strong></output>}
        </div>
      )}
      <RegisterPagination
        count={matches.length} total={rows.length} page={page} rowsPerPage={pageSize}
        onChange={(next, size) => change({ page: next ? String(next + 1) : "", size: size === 25 ? "" : String(size) })}
      />
    </Panel>
  );
}
