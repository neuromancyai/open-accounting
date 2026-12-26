import { memo, useEffect, useState } from "react";
import {
  Button,
  InputAdornment,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
} from "@mui/material";
import { Link } from "react-router";
import ArrowBack from "@mui/icons-material/ArrowBack";
import Search from "@mui/icons-material/Search";
import { catalog } from "@open-accounting/ontology";
import { Brand, Footer } from "./Launcher.js";

import { date } from "./display.js";
import { ActMeta, LawRegister, CatalogMain } from "./Catalog.styles.js";
import { StatusChip, Tools, TableFooter } from "./layout.js";
import { Launch, LaunchHeader } from "./Launcher.styles.js";

const labels = { scoped: "V profilu", partial: "Částečně", planned: "V plánu", inventory: "K posouzení" };
const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
type Act = (typeof catalog.instruments)[number];

const groups = catalog.instruments.map((act) => {
  const rows = catalog.provisions
    .filter((p) => p.id === act.id)
    .map((p) => {
      const search = normalize(
        [
          p.provision,
          p.heading,
          p.scope,
          p.gap,
          labels[p.status],
          p.supportedSince,
          ...p.implementations.map((i) => i.symbol),
        ].join(" "),
      );
      return { ...p, search };
    });
  const search = normalize(
    [act.act, act.title, act.validFrom, act.effectiveFrom, date(act.validFrom), date(act.effectiveFrom)].join(" "),
  );
  return { act, rows, search };
});

const Instrument = memo(function Instrument({ act, inventory }: { act: Act; inventory: boolean }) {
  return (
    <TableRow className="act-heading">
      <TableCell component="th" scope="rowgroup" colSpan={5}>
        <ActMeta className="act-meta">
          <strong>
            <a href={act.official} target="_blank" rel="noopener">
              {act.act}
            </a>{" "}
            {act.title}
          </strong>
          <a href={act.consolidated} target="_blank" rel="noopener" title="Data platnosti a účinnosti předpisu">
            <span>
              Platnost od <time dateTime={act.validFrom}>{date(act.validFrom)}</time>
            </span>
            <span>
              Účinnost od <time dateTime={act.effectiveFrom}>{date(act.effectiveFrom)}</time>
            </span>
          </a>
          <span className="act-version">
            {act.supportedSince ? "Podpora od " + act.supportedSince : inventory ? labels.inventory : "Bez podpory"}
          </span>
        </ActMeta>
      </TableCell>
    </TableRow>
  );
});

const Provision = memo(function Provision({ row: p }: { row: (typeof groups)[number]["rows"][number] }) {
  return (
    <TableRow className="provision">
      <TableCell>
        <a href={p.section} target="_blank" rel="noopener">
          {p.provision}
        </a>
        {p.heading && <small className="statute-heading">{p.heading}</small>}
      </TableCell>
      <TableCell className="scope">
        {p.scope}
        {p.gap && <small>{p.gap}</small>}
      </TableCell>
      <TableCell>
        <StatusChip className={p.status} size="small" label={labels[p.status]} />
      </TableCell>
      <TableCell className="since">{p.supportedSince ?? "—"}</TableCell>
      <TableCell>
        {p.implementations.map((i) => (
          <code key={i.id} title={i.module}>
            {i.symbol}
          </code>
        ))}
        {!p.implementations.length && "—"}
      </TableCell>
    </TableRow>
  );
});

const select = { select: { native: true }, inputLabel: { shrink: true } };
function Register() {
  const [query, setQuery] = useState("");
  const [act, setAct] = useState("");
  const [status, setStatus] = useState("");
  const term = normalize(query.trim());
  const visible = groups.flatMap((group) => {
    if (act && group.act.id !== act) return [];
    const matches = group.search.includes(term);
    if (!group.rows.length) return matches && (!status || status === "inventory") ? [group] : [];
    const rows = group.rows.filter((p) => (!status || p.status === status) && (matches || p.search.includes(term)));
    return rows.length ? [{ ...group, rows }] : [];
  });
  return (
    <LawRegister variant="outlined" className="laws-register">
      <Tools className="tools">
        <TextField
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Hledat zákon, paragraf, verzi nebo funkci…"
          slotProps={{
            htmlInput: { "aria-label": "Hledat" },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <Search fontSize="small" />
                </InputAdornment>
              ),
            },
          }}
        />
        <TextField select label="Předpis" value={act} onChange={(e) => setAct(e.target.value)} slotProps={select}>
          <option value="">Všechny předpisy</option>
          {groups.map(({ act }) => (
            <option key={act.id} value={act.id}>
              {act.act} · {act.title}
            </option>
          ))}
        </TextField>
        <TextField select label="Pokrytí" value={status} onChange={(e) => setStatus(e.target.value)} slotProps={select}>
          <option value="">Všechny stavy</option>
          {Object.entries(labels).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </TextField>
      </Tools>
      <TableContainer>
        <Table aria-label="Pokrytí předpisů">
          <TableHead>
            <TableRow>
              {["Ustanovení", "Rozsah a omezení", "Pokrytí", "Od verze", "Implementace"].map((name) => (
                <TableCell key={name}>{name}</TableCell>
              ))}
            </TableRow>
          </TableHead>
          {visible.map(({ act, rows }) => (
            <TableBody key={act.id}>
              <Instrument act={act} inventory={!rows.length} />
              {rows.map((p) => (
                <Provision key={p.key} row={p} />
              ))}
            </TableBody>
          ))}
          {!visible.length && (
            <TableBody>
              <TableRow>
                <TableCell className="empty" colSpan={5}>
                  Žádné odpovídající předpisy.
                </TableCell>
              </TableRow>
            </TableBody>
          )}
        </Table>
      </TableContainer>
      <TableFooter role="status">
        Předpisy {visible.length} z {groups.length} · Ustanovení {visible.reduce((n, g) => n + g.rows.length, 0)} z{" "}
        {catalog.provisions.length}
      </TableFooter>
    </LawRegister>
  );
}

export function Catalog() {
  useEffect(() => {
    document.title = "Katalog předpisů · Open Accounting";
  }, []);
  return (
    <Launch>
      <LaunchHeader>
        <Brand />
        <Button component={Link} to="/" startIcon={<ArrowBack />}>
          Zpět do aplikace
        </Button>
      </LaunchHeader>
      <CatalogMain>
        <h1>Katalog předpisů</h1>
        <p>
          Rozsah podpory pro tuzemské firmy a OSVČ v roce {catalog.profile.from.slice(0, 4)}. Data platnosti a účinnosti
          se vztahují k původnímu předpisu. Jednotlivé novely mohou mít vlastní účinnost.
        </p>
        <Register />
      </CatalogMain>
      <Footer />
    </Launch>
  );
}
