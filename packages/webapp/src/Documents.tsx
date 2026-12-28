import { memo, useEffect, useMemo, useRef } from "react";
import {
  Button,
  ButtonBase,
  InputAdornment,
  Paper,
  Tab,
  Tabs,
  TableRow,
  TableCell,
  TableSortLabel,
  TextField,
} from "@mui/material";
import { styled } from "@mui/material/styles";
import Add from "@mui/icons-material/Add";
import Search from "@mui/icons-material/Search";
import Attachment from "@mui/icons-material/AttachFile";
import Sale from "@mui/icons-material/NorthEast";
import Purchase from "@mui/icons-material/SouthWest";
import { Link, useOutletContext, useSearchParams } from "react-router";
import {
  czk,
  minor,
  DocumentKind,
  type Book,
  type DocumentRow,
  type Register,
  type Receivable,
  documentRows,
} from "@open-accounting/ontology";
import { date, money, statuses } from "./display.js";
import { Files } from "./DocumentFiles.js";
import { agendaPath, isAdvance } from "./paths.js";
import { kinds, registerFor, rowLink } from "./documentForm.js";
import { useAbsoluteNavigate } from "./navigation.js";
import { DataTable, Detail } from "./Agendas.js";
import { PurchaseDetail, RegisterPanel } from "./Agendas.styles.js";
import { Tools, StatusChip } from "./layout.js";
import { border, theme } from "./theme.js";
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
    backgroundColor: "#dedbff",
    color: "#5346cb",
  },
  "& [data-page=purchase] .MuiSvgIcon-root": { backgroundColor: "#cef1e5", color: "#08775b" },
});

const FloatingActions = styled("div")({
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  position: "fixed",
  zIndex: theme.zIndex.fab,
  right: "clamp(24px, 3.8vw, 52px)",
  bottom: "calc(44px + env(safe-area-inset-bottom))",
  background: "#fff",
  border: "1px solid #dfe3ee",
  borderRadius: 15,
  boxShadow: "0 3px 10px #1922370e, 0 1px 3px #1922370a",
  "&::after": {
    content: '""',
    position: "absolute",
    left: "50%",
    top: 12,
    bottom: 12,
    width: 1,
    background: "#e4e8f1",
    pointerEvents: "none",
  },
  "& a": {
    height: 44,
    paddingInline: 14,
    gap: 7,
    borderRadius: "14px 0 0 14px",
    fontSize: 13,
    fontWeight: 500,
    color: "#39465e",
    whiteSpace: "nowrap",
    transition: "background-color 120ms",
  },
  "& a:last-of-type": { borderRadius: "0 14px 14px 0" },
  "& a.Mui-focusVisible": { outline: "2px solid " + theme.palette.primary.main, outlineOffset: -2 },
  "& .MuiSvgIcon-root": { fontSize: 19, padding: 1, borderRadius: 6, background: "#efedff", color: "#5549d6" },
  "& [data-action=receive] .MuiSvgIcon-root": { background: "#e1f6ef", color: "#08775b" },
  "@media(hover:hover)": {
    "& [data-action=issue]:hover": { backgroundColor: "#f6f5ff" },
    "& [data-action=receive]:hover": { backgroundColor: "#f1faf7" },
  },
  "@media(max-width:850px), (max-height:735px)": {
    right: 20,
    bottom: "calc(18px + env(safe-area-inset-bottom))",
  },
  "@media(max-width:480px)": {
    insetInline: 0,
    marginInline: "auto",
    width: "fit-content",
  },
});

const directions = [
  { page: "invoice", tab: "Vydané", Icon: Sale, action: "issue", label: "Vydat" },
  { page: "purchase", tab: "Přijaté", Icon: Purchase, action: "receive", label: "Přijmout" },
] as const;

const DocumentHeader = memo(function DocumentHeader({
  root,
  list,
  write,
}: {
  root: string;
  list: "invoice" | "purchase";
  write: boolean;
}) {
  return (
    <Toolbar aria-label="Doklady">
      <Tabs variant="fullWidth" value={list} aria-label="Směr dokladů">
        {directions.map(({ page, tab, Icon }) => (
          <Tab
            key={page}
            component={Link}
            data-page={page}
            label={tab}
            value={page}
            icon={<Icon />}
            iconPosition="start"
            to={agendaPath(root, page)}
          />
        ))}
      </Tabs>
      {write && (
        <FloatingActions data-document-actions role="group" aria-label="Nový doklad">
          {directions.map(({ page, action, label }) => (
            <ButtonBase
              key={page}
              data-action={action}
              aria-label={label + " doklad"}
              component={Link}
              to={agendaPath(root, page) + "/new"}
              state={{ overlay: true }}
            >
              <Add /> {label}
            </ButtonBase>
          ))}
        </FloatingActions>
      )}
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
  "& > .register": { flex: "1 0 220px" },
  // Reserve space inside the register on desktop. On narrow or short screens the
  // whole list scrolls together above the actions, including the filters and detail.
  "&[data-write] > .register": {
    paddingBottom: "calc(84px + env(safe-area-inset-bottom))",
    flexBasis: 284,
  },
  "@media(max-width:850px), (max-height:735px)": {
    "&[data-write]": { marginBottom: "calc(64px + env(safe-area-inset-bottom))" },
    "&[data-write] > .register": { flexBasis: "auto", paddingBottom: 0 },
    "&[data-write] > .register > .MuiTableContainer-root": { flex: "1 0 auto", maxHeight: "none" },
  },
  "& .totals": { display: "grid", gap: 14, gridTemplateColumns: "repeat(3,minmax(0,1fr))" },
  "& .totals a": {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    padding: "15px 18px",
    border,
    background: "#fff",
    borderRadius: 11,
    flexWrap: "wrap",
    fontSize: 13,
    color: theme.palette.text.secondary,
  },
  "& .totals a[aria-current], & .totals a:hover": { background: "#f3f2ff", borderColor: "#a8a1f2", color: "#4c42c7" },
  "& .totals b": { fontSize: 18, color: "#192237", letterSpacing: -0.35, fontVariantNumeric: "tabular-nums" },
  "& .totals small": { fontSize: 12, marginLeft: 8 },
  "& .tools > *": { minWidth: 0 },
  "& .tools .MuiTextField-root": { maxWidth: 185 },
  "& .tools .search": { maxWidth: 360, marginRight: "auto" },
  "& .tools .MuiInputLabel-root": { fontSize: 14 },
  "& .tools .MuiInputLabel-shrink": { background: "#fff", paddingRight: 3 },
  "& .register td svg": { fontSize: 16, verticalAlign: "middle", marginRight: 6 },
  "& td .sub": { display: "block", fontSize: 12, color: theme.palette.text.secondary },
  "& .detail": { overflowWrap: "anywhere" },
  "& .detail > div": { minWidth: 0 },
  "& .files": { padding: "10px 18px" },
  "& .files:empty": { display: "none" },
  "@media(max-width:850px)": {
    "& .totals": { gap: 7 },
    "& .totals a": { padding: 10, alignContent: "flex-start" },
    "& .totals b": { fontSize: 15 },
    "& .tools": { flexWrap: "wrap" },
    "& .tools .MuiTextField-root": { flex: "1 1 27%", maxWidth: "none" },
    "& .tools .search": { flexBasis: "100%" },
  },
  "@media(max-width:540px)": {
    "& .totals": { gridTemplateColumns: "1fr" },
    "& .totals a": { padding: "8px 12px" },
    "& .tools .MuiTextField-root": { flexBasis: "40%" },
    "& .tools .MuiTextField-root.search": { flexBasis: "100%" },
    "& .register table, & .register tbody": { display: "block", minWidth: 0, width: "100%" },
    "& .register thead": { display: "none" },
    "& .register tr": {
      display: "grid",
      gridTemplateColumns: "minmax(0, 1fr) auto",
      alignItems: "center",
      padding: "12px 14px",
      borderBottom: border,
      columnGap: 10,
      rowGap: 4,
    },
    "& .register tr.selected": { boxShadow: "inset 3px 0 " + theme.palette.primary.main },
    "& .register tr td": {
      display: "block",
      overflow: "hidden",
      whiteSpace: "nowrap",
      textOverflow: "ellipsis",
      padding: 0,
      border: 0,
      fontSize: 13,
      boxShadow: "none",
    },
    "& .register tr td:nth-of-type(1)": { gridColumn: 1, gridRow: 1 },
    "& .register tr td:nth-of-type(2)": {
      gridColumn: 1,
      gridRow: 3,
      color: theme.palette.text.secondary,
      fontSize: 12,
    },
    "& .register tr td:nth-of-type(3)": { gridColumn: 1, gridRow: 2 },
    "& .register tr td:nth-of-type(4)": { gridColumn: 2, gridRow: 2, textAlign: "right", fontSize: 12 },
    "& .register tr td:nth-of-type(5)": { display: "none" },
    "& .register tr td:nth-of-type(6)": { gridColumn: 2, gridRow: 3, textAlign: "right" },
    "& .register tr td:nth-of-type(7)": { gridColumn: 2, gridRow: 1 },
    "& .register td .number": { maxWidth: "100%" },
    "& .register td.empty": { gridColumn: "1/-1", padding: "18px 0" },
    "& .register tr td:first-of-type .sub": { display: "inline", marginLeft: 8 },
    "& .register .MuiTableContainer-root": { maxHeight: "none" },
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
  const extra = book.supporting?.find((r) => r.id === row.id);
  const record = purchase ?? extra ?? book.advances?.find((r) => r.id === row.id);
  const links = extra && "originalId" in extra ? [extra.originalId] : extra?.kind === "final" ? extra.advanceIds : [];
  const received = row.direction === "received";
  const applied = book.supporting?.find((d) => d.kind === "final" && d.advanceIds.includes(row.id));
  const next = applied
    ? undefined
    : row.kind === "advance"
      ? "advance-tax"
      : row.kind === "advance-tax"
        ? "final"
        : purchase?.rate
          ? "correction"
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
          {purchase && <small>Plnění {date(purchase.suppliedOn)}</small>}
          {extra && "taxableOn" in extra && <small>Datum pro DPH {date(extra.taxableOn)}</small>}
          {row.dueOn && <small>Splatnost {date(row.dueOn)}</small>}
          {purchase?.lines ? (
            purchase.lines.map((l, i) => (
              <small key={i}>
                {l.description} · {l.quantity} × {money(czk(minor(l.unitNet)))} Kč
              </small>
            ))
          ) : (
            <small>{row.description}</small>
          )}
        </div>
        <div>
          {extra?.kind === "final" ? "Rozdíl po zálohách" : "Celkem"}
          <b>{money(row.amount)} Kč</b>
          {purchase?.rate && (
            <small>
              DPH {purchase.rate} % · {money(purchase.tax.vat)} Kč
            </small>
          )}
          {extra?.difference && (
            <small>
              Základ {money(extra.difference.base)} Kč · DPH {money(extra.difference.vat)} Kč
            </small>
          )}
        </div>
      </PurchaseDetail>
      <div className="files">
        {received && <Files source={row.id} />}
        {next && write && (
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
  status,
}: {
  row: DocumentRow;
  href: string;
  active: boolean;
  attached: boolean;
  status?: Receivable["status"];
}) {
  const navigate = useAbsoluteNavigate();
  const issued = row.direction === "issued";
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
        if (!(e.target as Element).closest("a") && !e.ctrlKey && !e.metaKey) void navigate(href);
      }}
    >
      <TableCell>
        <ButtonBase className="number" component={Link} data-open={row.id} to={href}>
          {row.number}
        </ButtonBase>
        {row.document && <span className="sub">{row.document}</span>}
      </TableCell>
      <TableCell>
        {issued ? <Sale color="primary" titleAccess="Vydané" /> : <Purchase color="success" titleAccess="Přijaté" />}
        {kinds[row.kind]}
      </TableCell>
      <TableCell>
        {attached && <Attachment titleAccess="Přiložené PDF" />}
        {row.party.name}
      </TableCell>
      <TableCell>{date(row.date)}</TableCell>
      <TableCell>{row.dueOn ? date(row.dueOn) : "—"}</TableCell>
      <TableCell>
        {status ? <StatusChip className={status} label={statuses[status]} /> : <span className="sub">Evidováno</span>}
      </TableCell>
      <TableCell align="right">
        <b>{money(row.amount)} Kč</b>
      </TableCell>
    </TableRow>
  );
});
const months = Array.from({ length: 12 }, (_, i) => new Date(2026, i, 1).toLocaleString("cs", { month: "long" }));
export function Documents({ page, selected, tab, current, receivables }: Props) {
  const {
    root,
    workspace: { book, role, files, documents },
  } = useOutletContext<Context>();
  const [params, update] = useSearchParams();
  const navigate = useAbsoluteNavigate();
  const write = role !== "reader";
  const out = page === "invoice" || page === "issuedAdvance";
  const list = out ? "invoice" : "purchase";
  const direction = out ? "issued" : "received";
  const term = params.get("q") ?? "",
    month = params.get("month") ?? "",
    status = page === "invoice" ? (params.get("status") ?? "") : "";
  const kind = isAdvance(page) ? "advance" : (params.get("type") ?? "");
  const ascending = params.get("order") === "asc";
  const id = selected || params.get("record") || "";
  const search = useRef<HTMLInputElement>(null),
    table = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => documentRows(book), [book]);
  const attached = useMemo(() => new Set(files.map((f) => f.source)), [files]);
  const states = useMemo(() => new Map(receivables.map((r) => [r.invoice.id, r.status])), [receivables]);
  const set = (name: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    next.delete("record");
    if (name === "type" && value !== "invoice") next.delete("status");
    if (selected || (name === "type" && isAdvance(page)))
      void navigate(agendaPath(root, name === "type" ? list : page) + "?" + next, { replace: true });
    else update(next, { replace: true });
  };
  const base = useMemo(() => {
    const q = term.trim().toLocaleLowerCase("cs");
    return rows.filter(
      (r) =>
        r.direction === direction &&
        (!month || r.date.slice(5, 7) === month) &&
        (!status || states.get(r.id) === status) &&
        (!q ||
          [r.party.name, r.party.ico, r.party.dic, r.number, r.document, r.variableSymbol, r.description]
            .join(" ")
            .toLocaleLowerCase("cs")
            .includes(q)),
    );
  }, [term, direction, month, status, rows, states]);
  const filtered = useMemo(
    () =>
      base
        .filter((r) => !kind || r.kind === kind)
        .sort(
          (a, b) =>
            (ascending ? 1 : -1) *
            (a.date.localeCompare(b.date) || a.number.localeCompare(b.number, "cs", { numeric: true })),
        ),
    [base, kind, ascending],
  );
  const active = filtered.find((r) => r.id === id);
  const filters = new URLSearchParams(params);
  filters.delete("record");
  const suffix = filters.toString();
  const href = (r: DocumentRow) => {
    const dest = rowLink(root, r);
    if (!suffix || (r.kind === "advance" && !isAdvance(page))) return dest;
    return dest + (dest.includes("?") ? "&" : "?") + suffix;
  };
  useEffect(() => {
    if (id) table.current?.querySelector(".selected")?.scrollIntoView({ block: "nearest" });
  }, [id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector("[role=dialog]")) return;
      if (e.ctrlKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search.current?.focus();
        return;
      }
      if ((e.target as Element).matches("input,select,textarea,button")) return;
      if (write && e.key === "Insert") void navigate(agendaPath(root, page) + "/new", { state: { overlay: true } });
      const step = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
      const home = e.ctrlKey && e.key === "Home";
      if (!step && !home) return;
      e.preventDefault();
      const next = filtered[home ? 0 : filtered.findIndex((r) => r.id === id) + step];
      if (next) void navigate(href(next), { replace: true });
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [root, page, write, filtered, id, suffix, navigate]);
  const total = (type: "invoice" | "advance") => {
    const entries = base.filter((r) => r.kind === type);
    const value = czk(entries.reduce((sum, r) => sum + minor(r.amount), 0n));
    const target = registerFor(direction, type);
    const url = new URLSearchParams(filters);
    url.delete("type");
    if (type === "invoice" && kind !== "invoice") url.set("type", type);
    const selectedCard = kind === type;
    if (type === "advance") url.delete("status");
    const to = agendaPath(root, selectedCard ? list : target);
    return (
      <ButtonBase
        component={Link}
        to={to + (url.size ? "?" + url : "")}
        aria-current={selectedCard ? "true" : undefined}
        data-page={type === "advance" ? target : undefined}
      >
        <span>
          {type === "advance" ? "Zálohové faktury" : out ? "Vydané faktury" : "Přijaté faktury"}
          <small>{entries.length}×</small>
        </span>
        <b>{money(value)} Kč</b>
      </ButtonBase>
    );
  };
  return (
    <>
      <DocumentHeader root={root} list={list} write={write} />
      <Area data-write={write || undefined}>
        {!active && (
          <div className="totals">
            {total("invoice")}
            {total("advance")}
            <ButtonBase component={Link} to={agendaPath(root, list)}>
              <span>Doklady celkem</span>
              <b>{base.length}</b>
            </ButtonBase>
          </div>
        )}
        {active && current ? (
          <Detail layout={documents.layout} root={root} row={current} write={write} tab={tab} />
        ) : (
          active && <OtherDetail book={book} row={active} rows={rows} write={write} root={root} />
        )}
        <RegisterPanel variant="outlined" className="register" ref={table}>
          <Tools className="tools">
            <TextField
              className="search"
              type="search"
              inputRef={search}
              placeholder="Číslo, kontakt, VS nebo popis"
              value={term}
              onChange={(e) => set("q", e.target.value)}
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <Search fontSize="small" />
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
              {DocumentKind.options
                .filter((k) => !out || !(k === "receipt" || k === "other"))
                .map((k) => (
                  <option key={k} value={k}>
                    {kinds[k]}
                  </option>
                ))}
            </TextField>
            <TextField
              select
              label="Období"
              slotProps={select}
              value={month}
              onChange={(e) => set("month", e.target.value)}
            >
              <option value="">Celý rok</option>
              {months.map((s, i) => (
                <option key={s} value={String(i + 1).padStart(2, "0")}>
                  {s}
                </option>
              ))}
            </TextField>
            {page === "invoice" && (!kind || kind === "invoice") && (
              <TextField
                label="Stav faktury"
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
              <Button component={Link} to={agendaPath(root, list)}>
                Zavřít
              </Button>
            )}
          </Tools>
          <DataTable
            labels={[
              "Číslo",
              "Typ",
              "Kontakt",
              <TableSortLabel
                active
                direction={ascending ? "asc" : "desc"}
                onClick={() => set("order", ascending ? "" : "asc")}
              >
                {out ? "Vystaveno" : "Přijato"}
              </TableSortLabel>,
              "Splatnost",
              "Stav",
              <span className="num">Celkem</span>,
            ]}
            count={filtered.length}
          >
            {filtered.map((r) => (
              <Item
                key={r.id}
                row={r}
                href={href(r)}
                active={r.id === id}
                status={states.get(r.id)}
                attached={attached.has(r.id)}
              />
            ))}
          </DataTable>
        </RegisterPanel>
      </Area>
    </>
  );
}
