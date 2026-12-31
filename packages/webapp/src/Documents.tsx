import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  InputAdornment,
  Paper,
  Tab,
  Tabs,
  TableRow,
  TableCell,
  TextField,
} from "@mui/material";
import { darken, styled } from "@mui/material/styles";
import Add from "@mui/icons-material/Add";
import Search from "@mui/icons-material/SearchRounded";
import Attachment from "@mui/icons-material/AttachFile";
import Schedule from "@mui/icons-material/Schedule";
import Sale from "@mui/icons-material/NorthEast";
import Purchase from "@mui/icons-material/SouthWest";
import { Link, useOutletContext, useSearchParams } from "react-router";
import {
  bankAccountKey,
  invoiceProgress,
  signedMinor,
  type Book,
  type DocumentRow,
  type Invoice,
  type ReceivedInvoice,
  type Register,
  type Receivable,
  documentRows,
} from "@open-accounting/ontology";
import { date, money, statuses } from "./display.js";
import { Files } from "./DocumentFiles.js";
import { agendaPath, isAdvance } from "./paths.js";
import { invoiceKinds, isInvoiceKind, kinds, registerFor, rowLink } from "./documentForm.js";
import { useAbsoluteNavigate } from "./navigation.js";
import { Detail, ReceivedDetail } from "./Agendas.js";
import { DeleteInvoice } from "./InvoiceActions.js";
import { useWork } from "./WorkSession.js";
import { RegisterPagination, RegisterTable, type RegisterColumn } from "./RegisterTable.js";
import { PurchaseDetail, RegisterPanel } from "./Agendas.styles.js";
import { Tools, StatusChip } from "./layout.js";
import { tableHeaderBackground, theme } from "./theme.js";
import type { Context } from "./Workspace.js";

const Toolbar = styled("header")({
  flexShrink: 0,
  "& .MuiTabs-root": {
    minHeight: 0,
    background: "#e9ecf4",
    borderRadius: 13,
  },
  "& .MuiTabs-indicator": { display: "none" },
  "& .MuiTabs-list": { padding: 4 },
  "& .MuiTab-root": {
    minHeight: 38,
    minWidth: 0,
    maxWidth: "none",
    padding: "6px 16px",
    borderRadius: 10,
    fontSize: 14.5,
    fontWeight: 600,
    textTransform: "none",
    color: "#56627b",
    transition: "background-color 140ms, color 140ms",
  },
  "& .MuiTab-root:hover": { backgroundColor: "#ffffff70", color: theme.palette.text.primary },
  "& .MuiTab-root.Mui-selected": {
    background: "#fff",
    color: theme.palette.text.primary,
    boxShadow: "0 1px 4px #1922371c, 0 1px 1px #19223708",
  },
  "& .MuiTab-root.Mui-focusVisible": { outline: "2px solid " + theme.palette.primary.main, outlineOffset: -2 },
  "& .MuiTab-root .MuiSvgIcon-root": {
    padding: 3,
    fontSize: 23,
    borderRadius: 7,
    marginRight: 9,
  },
});

export const directions = {
  issued: {
    page: "invoice",
    tab: "Vydané",
    Icon: Sale,
    action: "issue",
    label: "Vydat",
    colors: { backgroundColor: "#dedbff", color: "#5346cb" },
  },
  received: {
    page: "purchase",
    tab: "Přijaté",
    Icon: Purchase,
    action: "receive",
    label: "Přijmout",
    colors: { backgroundColor: "#cef1e5", color: "#08775b" },
  },
} as const;

function directionFor(page: Register) {
  return page === "invoice" || page === "issuedAdvance" ? "issued" : "received";
}

export function DocumentAction({ root, page }: { root: string; page: Register }) {
  const { page: target, action, label, colors } = directions[directionFor(page)];
  const { backgroundColor, color } = action === "receive"
    ? colors
    : { backgroundColor: theme.palette.primary.main, color: "common.white" };
  return (
    <Button
      variant="contained"
      startIcon={<Add />}
      data-action={action}
      aria-label={label + " fakturu"}
      component={Link}
      to={agendaPath(root, target) + "/new"}
      state={{ overlay: true }}
      sx={{
        backgroundColor,
        color,
        minWidth: 126,
        "&:hover": { backgroundColor: darken(backgroundColor, action === "receive" ? 0.06 : 0.12) },
      }}
    >
      {label}
    </Button>
  );
}

const DocumentHeader = memo(function DocumentHeader({ root, list }: { root: string; list: "invoice" | "purchase" }) {
  return (
    <Toolbar aria-label="Faktury">
      <Tabs variant="fullWidth" value={list} aria-label="Směr faktur">
        {Object.values(directions).map(({ page, tab, Icon, colors }) => (
          <Tab
            key={page}
            component={Link}
            data-page={page}
            label={tab}
            value={page}
            icon={<Icon sx={colors} />}
            iconPosition="start"
            to={agendaPath(root, page)}
          />
        ))}
      </Tabs>
    </Toolbar>
  );
});

const Area = styled("div")({
  display: "flex",
  flexDirection: "column",
  gap: 14,
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  "& > *": { flexShrink: 0 },
  containerType: "inline-size",
  "& > .register": { flex: "1 0 265px" },
  "& .tools": { flexShrink: 0 },
  "& .tools > *": { minWidth: 0 },
  "& .tools .MuiButton-root": { flexShrink: 0 },
  "& .tools .MuiTextField-root": { maxWidth: 185 },
  "& .tools .search": { flex: "1 1 240px", maxWidth: "none" },
  "& .tools .MuiInputLabel-root": { fontSize: 14 },
  "& .tools .MuiInputLabel-shrink": { background: tableHeaderBackground, paddingRight: 3 },
  "& .register td a": { color: "inherit", fontWeight: 600 },
  "& .register td .truncate > svg": { fontSize: 16, verticalAlign: "middle", marginRight: 6 },
  "& .detail": { overflowWrap: "anywhere" },
  "& .detail > div": { minWidth: 0 },
  "& .files": { padding: "10px 18px" },
  "& .files:empty": { display: "none" },
  "@container (max-width: 850px)": {
    "& > .register": { flexBasis: 320 },
    "& .tools": { flexWrap: "wrap" },
    "& .tools .MuiTextField-root": { flex: "1 1 22%", maxWidth: "none" },
    "& .tools .search": { flexBasis: "100%" },
  },
  "@container (max-width: 540px)": {
    "& > .register": { flexBasis: 395 },
    "& .tools .MuiTextField-root": { flexBasis: "40%" },
    "& .tools .MuiTextField-root.search": { flexBasis: "100%" },
  },
});
const select = { select: { native: true }, inputLabel: { shrink: true } };
function OtherDetail({
  book,
  row,
  rows,
  root,
  write,
}: {
  book: Book;
  row: DocumentRow;
  rows: DocumentRow[];
  root: string;
  write: boolean;
}) {
  const purchase = book.purchases?.find((r) => r.id === row.id);
  if (purchase) return <ReceivedDetail key={purchase.id} invoice={purchase} root={root} write={write} />;
  const extra = book.supporting?.find((r) => r.id === row.id);
  const record = extra ?? book.advances?.find((r) => r.id === row.id);
  const links = extra && "originalId" in extra ? [extra.originalId] : extra?.kind === "final" ? extra.advanceIds : [];
  const received = row.direction === "received";
  const applied = book.supporting?.find((d) => d.kind === "final" && d.advanceIds.includes(row.id));
  const next = applied
    ? undefined
    : row.kind === "advance"
      ? "advance-tax"
      : row.kind === "advance-tax"
        ? "final"
        : undefined;
  return (
    <Paper variant="outlined">
      <PurchaseDetail className="detail">
        <div>
          {kinds[row.kind]}
          <b>{row.number}</b>
          <small>
            <Link to={root + "/inbox?record=" + encodeURIComponent(row.id)}>Podklady</Link>
          </small>
          {row.document && <small>Doklad dodavatele {row.document}</small>}
          {applied && (
            <small>
              Vyúčtováno v <Link to={rowLink(root, applied)}>{applied.number}</Link>
            </small>
          )}
          {links.map((id) => {
            const r = rows.find((d) => d.id === id);
            return (
              r && (
                <Link to={rowLink(root, r)} key={id}>
                  {r.document ?? r.number}{" "}
                </Link>
              )
            );
          })}
          {row.variableSymbol && <small>VS {row.variableSymbol}</small>}
          {record?.bankAccount && <small>{record.bankAccount}</small>}
        </div>
        <div>
          {received ? "Dodavatel" : "Odběratel"}
          <b>{row.party.name}</b>
          {row.party.seat}
          <small>
            {row.party.ico} {row.party.dic}
          </small>
        </div>
        <div>
          {record && <>Vystaveno {date(record.issuedOn)}</>}
          {received && <small>Přijato {date(row.date)}</small>}
          {extra && "taxableOn" in extra && <small>Datum pro DPH {date(extra.taxableOn)}</small>}
          {row.dueOn && <small>Splatnost {date(row.dueOn)}</small>}
          <small>{row.description}</small>
        </div>
        <div>
          {extra?.kind === "final" ? "Rozdíl po zálohách" : "Celkem"}
          <b>{money(row.amount)} Kč</b>
          {extra?.difference && (
            <small>
              Základ {money(extra.difference.base)} Kč · DPH {money(extra.difference.vat)} Kč
            </small>
          )}
        </div>
      </PurchaseDetail>
      <div className="files">
        {received && <Files source={row.id} />}
        {received && next && write && (
          <Button
            component={Link}
            state={{ overlay: true }}
            to={
              agendaPath(root, registerFor(row.direction, next)) +
              "/new?type=" +
              next +
              "&original=" +
              encodeURIComponent(row.id)
            }
          >
            + {kinds[next]}
          </Button>
        )}
      </div>
    </Paper>
  );
}
type SortKey = "number" | "document" | "kind" | "contact" | "date" | "dueOn" | "status" | "amount";
const collator = new Intl.Collator("cs", { numeric: true, sensitivity: "base" });
function documentColumns(issued: boolean): RegisterColumn<SortKey>[] {
  return [
    ["number", "Číslo", 136],
    ...(issued ? [] : [["document", "Č. dodavatele", 140] as const]),
    ["kind", "Typ", "17%"],
    ["contact", issued ? "Odběratel" : "Dodavatel", "auto"],
    ["date", issued ? "Vystaveno" : "Přijato", 116],
    ["dueOn", "Splatnost", 110],
    ...(issued ? [["status", "Stav úhrady", 126] as const] : []),
    ["amount", "Celkem", 150, "right"],
  ];
}

type Props = {
  page: Register;
  selected: string;
  tab: number;
  current?: Receivable;
  receivables: Receivable[];
};
const Item = memo(function Item({
  row,
  href,
  active,
  attached,
  state,
  deletable,
}: {
  row: DocumentRow;
  href: string;
  active: boolean;
  attached: boolean;
  state?: { status: Receivable["status"]; pendingPosting: boolean };
  deletable?: ReadonlyMap<string, Invoice | ReceivedInvoice>;
}) {
  const navigate = useAbsoluteNavigate();
  const issued = row.direction === "issued";
  const invoice = deletable?.get(row.id);
  const amount = money(row.amount) + " Kč";
  const cls =
    row.kind === "advance"
      ? "advance-row"
      : row.kind === "invoice"
        ? issued
          ? "invoice-row"
          : "purchase-row"
        : "document-row";
  return (
    <TableRow
      hover
      className={cls + (active ? " selected" : "")}
      sx={{ cursor: "pointer" }}
      onClick={(e) => {
        const target = e.target as Element;
        if (!e.currentTarget.contains(target) || target.closest("a, button")) return;
        if (!e.ctrlKey && !e.metaKey) void navigate(href);
      }}
    >
      <TableCell>
        <Link className="truncate" data-open={row.id} to={href} title={row.number}>
          {state?.pendingPosting && <Schedule color="action" titleAccess="Čeká na zaúčtování" />}
          {row.number}
        </Link>
      </TableCell>
      {!issued && (
        <TableCell>
          <span className="truncate" title={row.document}>{row.document || "—"}</span>
        </TableCell>
      )}
      <TableCell>
        <span className="truncate" title={kinds[row.kind]}>
          {issued ? <Sale color="primary" titleAccess="Vydané" /> : <Purchase color="success" titleAccess="Přijaté" />}
          {kinds[row.kind]}
        </span>
      </TableCell>
      <TableCell>
        <span className="truncate" title={row.party.name}>
          {!issued && attached && <Attachment titleAccess="Přiložené PDF" />}
          {row.party.name}
        </span>
      </TableCell>
      <TableCell>{date(row.date)}</TableCell>
      <TableCell>{row.dueOn ? date(row.dueOn) : "—"}</TableCell>
      {issued && (
        <TableCell>
          {state ? <StatusChip className={state.status} label={statuses[state.status]} /> : "—"}
        </TableCell>
      )}
      <TableCell align="right">
        <b className="truncate" title={amount}>{amount}</b>
      </TableCell>
      {deletable && (
        <TableCell className="row-actions">
          {invoice && <DeleteInvoice invoice={invoice} active={active} />}
        </TableCell>
      )}
    </TableRow>
  );
});
const months = Array.from({ length: 12 }, (_, i) => new Date(2026, i, 1).toLocaleString("cs", { month: "long" }));
export function Documents({ page, selected, tab, current, receivables }: Props) {
  const {
    root,
    workspace: { book, role, files },
  } = useOutletContext<Context>();
  const [params, update] = useSearchParams();
  const navigate = useAbsoluteNavigate();
  const session = useWork();
  const write = role !== "reader";
  const direction = directionFor(page);
  const out = direction === "issued";
  const list = directions[direction].page;
  const term = params.get("q") ?? "";
  const year = params.get("year") ?? "";
  const month = params.get("month") ?? "";
  const type = params.get("type");
  const kind = isAdvance(page) ? "advance" : isInvoiceKind(type) ? type : "";
  const showStatusFilter = out && (!kind || kind === "invoice");
  const status = showStatusFilter ? (params.get("status") ?? "") : "";
  const columns = documentColumns(out);
  const sort = params.get("sort");
  const sortKey = columns.find(([key]) => key === sort)?.[0] ?? "date";
  const ascending = params.get("order") === "asc";
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const id = selected || params.get("record") || "";
  const search = useRef<HTMLInputElement>(null),
    table = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => documentRows(book), [book]);
  const attached = useMemo(() => new Set(files.map((f) => f.source)), [files]);
  const states = useMemo(() => new Map(receivables.map(({ invoice, status }) => {
    const progress = invoiceProgress(book.company, invoice);
    const pendingPosting = progress.type === "accounting" && progress.posting.type === "pending";
    return [invoice.id, { status, pendingPosting }] as const;
  })), [book.company, receivables]);
  const deletable = useMemo(() => {
    if (!write || session.id || (kind && kind !== "invoice")) return;
    const records = out ? book.invoices : book.purchases ?? [];
    return new Map<string, Invoice | ReceivedInvoice>(records.map((record) => [record.id, record] as const));
  }, [write, session.id, kind, out, book]);
  const directionRows = useMemo(
    () => rows.filter((row) => row.direction === direction && isInvoiceKind(row.kind)),
    [rows, direction],
  );
  const years = useMemo(() => {
    const values = new Set(directionRows.map((row) => row.date.slice(0, 4)));
    if (year) values.add(year);
    return [...values].sort().reverse();
  }, [directionRows, year]);
  const showYear = years.length > 1 || !!year;
  const set = (name: string, value: string, order?: "asc" | "desc") => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    if (order) next.set("order", order);
    if (name !== "page") next.delete("page");
    next.delete("record");
    if (name === "type" && value !== "invoice") next.delete("status");
    if (selected || (name === "type" && isAdvance(page)))
      void navigate(agendaPath(root, name === "type" ? list : page) + "?" + next, { replace: true });
    else update(next, { replace: true });
  };
  const filtered = useMemo(() => {
    const q = term.trim().toLocaleLowerCase("cs");
    const account = bankAccountKey(q);
    const matches = directionRows.filter(
      (r) =>
        (!kind || r.kind === kind) &&
        (!year || r.date.slice(0, 4) === year) &&
        (!month || r.date.slice(5, 7) === month) &&
        (!status || states.get(r.id)?.status === status) &&
        (!q ||
          (account && r.bankAccount && bankAccountKey(r.bankAccount) === account) ||
          [r.party.name, r.party.ico, r.party.dic, r.number, r.document, r.variableSymbol, r.constantSymbol,
            r.specificSymbol, r.bankAccount, r.description]
            .join(" ")
            .toLocaleLowerCase("cs")
            .includes(q)),
    );

    function value(row: DocumentRow) {
      switch (sortKey) {
        case "contact": return row.party.name;
        case "kind": return kinds[row.kind];
        case "status": {
          const state = states.get(row.id)?.status;
          return state ? statuses[state] : "";
        }
        default: return row[sortKey] ?? "";
      }
    }
    return matches.sort((a, b) => {
      const byColumn = sortKey === "amount"
        ? Number(signedMinor(a.amount) - signedMinor(b.amount))
        : collator.compare(value(a), value(b));
      return (ascending ? 1 : -1) * (byColumn || a.date.localeCompare(b.date) || collator.compare(a.number, b.number));
    });
  }, [term, kind, year, month, status, directionRows, states, sortKey, ascending]);
  const activeIndex = id ? filtered.findIndex((r) => r.id === id) : -1;
  // Old links can still open a receipt or other record without including it in invoice counts.
  const active = filtered[activeIndex] ?? (id
    ? rows.find((row) => row.id === id && row.direction === direction && !isInvoiceKind(row.kind))
    : undefined);
  const requestedPage = Math.max(0, (parseInt(params.get("page") ?? "", 10) || 1) - 1);
  const currentPage = activeIndex >= 0
    ? Math.floor(activeIndex / rowsPerPage)
    : Math.min(requestedPage, Math.max(0, Math.ceil(filtered.length / rowsPerPage) - 1));
  const start = currentPage * rowsPerPage;
  const emptyLabel = term.trim() || year || month || kind || status
    ? "Žádná shoda"
    : out ? "Zatím nemáte žádné vydané faktury" : "Zatím nemáte žádné přijaté faktury";
  const changePage = (pageIndex: number) => set("page", pageIndex ? String(pageIndex + 1) : "");
  const filters = new URLSearchParams(params);
  filters.delete("record");
  if (type && !isInvoiceKind(type)) filters.delete("type");
  const suffix = filters.toString();
  const href = (r: DocumentRow) => {
    const dest = rowLink(root, r);
    if (!suffix || (r.kind === "advance" && !isAdvance(page))) return dest;
    return dest + (dest.includes("?") ? "&" : "?") + suffix;
  };
  useEffect(() => {
    if (id) table.current?.querySelector(".selected")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [id, currentPage, rowsPerPage]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector("[role=dialog], [role=listbox]")) return;
      if (e.ctrlKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search.current?.focus();
        return;
      }
      if ((e.target as Element).closest("input,select,textarea,button,[role=combobox]")) return;
      if (write && e.key === "Insert") void navigate(agendaPath(root, page) + "/new", { state: { overlay: true } });
      const step = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
      const home = e.ctrlKey && e.key === "Home";
      if (!step && !home) return;
      e.preventDefault();
      const index = activeIndex >= 0 ? activeIndex + step : start;
      const next = filtered[home ? 0 : index];
      if (next) void navigate(href(next), { replace: true });
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [root, page, write, filtered, activeIndex, start, suffix, navigate]);
  return (
    <>
      <DocumentHeader root={root} list={list} />
      <Area>
        {active && current ? (
          <Detail root={root} row={current} pendingPosting={!!states.get(active.id)?.pendingPosting} write={write} tab={tab} />
        ) : (
          active && <OtherDetail book={book} row={active} rows={rows} write={write} root={root} />
        )}
        <RegisterPanel variant="outlined" className="register" ref={table}>
          <Tools className="tools" sx={{ bgcolor: tableHeaderBackground }}>
            <TextField
              className="search"
              type="search"
              inputRef={search}
              placeholder={out ? "Číslo, odběratel, účet, VS nebo popis" : "Číslo, dodavatel, účet, VS nebo popis"}
              value={term}
              onChange={(e) => set("q", e.target.value)}
              slotProps={{
                htmlInput: { "aria-label": "Hledat fakturu" },
                input: {
                  startAdornment: (
                    <InputAdornment position="start" disablePointerEvents>
                      <Search fontSize="small" color="action" />
                    </InputAdornment>
                  ),
                  endAdornment: <kbd>Ctrl K</kbd>,
                },
              }}
            />
            <TextField
              label="Typ dokladu"
              select
              slotProps={select}
              value={kind}
              onChange={(e) => set("type", e.target.value)}
            >
              <option value="">Všechny typy</option>
              {invoiceKinds.map((k) => (
                <option key={k} value={k}>
                  {kinds[k]}
                </option>
              ))}
            </TextField>
            {showYear && (
              <TextField select label="Rok" slotProps={select} value={year} onChange={(e) => set("year", e.target.value)}>
                <option value="">Všechny roky</option>
                {years.map((value) => <option key={value} value={value}>{value}</option>)}
              </TextField>
            )}
            <TextField
              select
              label={showYear ? "Měsíc" : "Období"}
              slotProps={select}
              value={month}
              onChange={(e) => set("month", e.target.value)}
            >
              <option value="">{showYear ? "Všechny měsíce" : "Celý rok"}</option>
              {months.map((s, i) => (
                <option key={s} value={String(i + 1).padStart(2, "0")}>
                  {s}
                </option>
              ))}
            </TextField>
            {showStatusFilter && (
              <TextField
                label="Stav úhrady"
                select
                slotProps={select}
                value={status}
                onChange={(e) => set("status", e.target.value)}
              >
                <option value="">Všechny stavy</option>
                {Object.entries(statuses).map(([v, n]) => (
                  <option key={v} value={v}>
                    {n}
                  </option>
                ))}
              </TextField>
            )}
            {active && (
              <Button onClick={() => changePage(currentPage)}>Zavřít</Button>
            )}
          </Tools>
          <RegisterTable
            key={`${currentPage}/${rowsPerPage}`}
            label={out ? "Vydané faktury" : "Přijaté faktury"}
            columns={columns}
            actionWidth={deletable ? 56 : undefined}
            minWidth={(out ? 980 : 994) + (deletable ? 56 : 0)}
            sort={{ key: sortKey, direction: ascending ? "asc" : "desc" }}
            onSort={({ key, direction }) => set("sort", key, direction)}
            empty={filtered.length ? undefined : emptyLabel}
          >
            {filtered.slice(start, start + rowsPerPage).map((r) => (
              <Item
                key={r.id}
                row={r}
                href={href(r)}
                active={r.id === id}
                state={states.get(r.id)}
                attached={attached.has(r.id)}
                deletable={deletable}
              />
            ))}
          </RegisterTable>
          <RegisterPagination
            count={filtered.length}
            total={directionRows.length}
            page={currentPage}
            rowsPerPage={rowsPerPage}
            onChange={(next, size) => {
              setRowsPerPage(size);
              changePage(next);
            }}
          />
        </RegisterPanel>
      </Area>
    </>
  );
}
