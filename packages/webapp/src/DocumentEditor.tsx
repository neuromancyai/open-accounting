import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Checkbox, FormControlLabel, IconButton, Paper, TextField } from "@mui/material";
import Delete from "@mui/icons-material/DeleteOutline";
import Close from "@mui/icons-material/Close";
import Add from "@mui/icons-material/Add";
import Back from "@mui/icons-material/ArrowBack";
import { useOutletContext, useSearchParams } from "react-router";
import {
  DocumentKind,
  documentRows,
  invoiceDates,
  periodAt,
  profile,
  sameParty,
  suggestNumber,
  type Book,
  type Direction,
  type Register,
} from "@open-accounting/ontology";
import { useDraft } from "./Draft.js";
import { PartnerFields } from "./Contacts.js";
import { FilePicker } from "./DocumentFiles.js";
import { LoaderButton } from "./LoaderButton.js";
import type { Context } from "./Workspace.js";
import { Editor } from "./DocumentEditor.styles.js";
import { errorText } from "./messages.js";
import { money } from "./display.js";
import { agendaPath, isAdvance } from "./paths.js";
import { useCloseOverlay } from "./navigation.js";
import { kinds, previewDocument, readDocument, registerFor, rowLink } from "./documentForm.js";
const select = { select: { native: true }, inputLabel: { shrink: true } };
const amount = { htmlInput: { inputMode: "decimal" as const } };
const day = { inputLabel: { shrink: true } };
const linkedKind = { correction: "invoice", "advance-tax": "advance", final: "advance-tax" } as const;
function availableReferences(book: Book, direction: Direction, kind: DocumentKind) {
  if (!(kind in linkedKind)) return [];
  const source = linkedKind[kind as keyof typeof linkedKind];
  const used = new Set(book.supporting?.flatMap((d) => (d.kind === "final" ? d.advanceIds : [])));
  const rates = new Map(
    [...book.invoices, ...(book.purchases ?? []), ...(book.supporting ?? [])].map((d) => [
      d.id,
      "rate" in d ? d.rate : null,
    ]),
  );
  return documentRows(book)
    .filter(
      (d) =>
        d.direction === direction && d.kind === source && !used.has(d.id) && (source === "advance" || rates.get(d.id)),
    )
    .map((d) => ({ ...d, rate: rates.get(d.id) }));
}

const Identifiers = memo(function Identifiers({
  received,
  number,
  optional,
}: {
  received: boolean;
  number: string;
  optional: boolean;
}) {
  const [symbol, change] = useState<string>();
  const [source, derive] = useState(received ? "" : number);
  const digits = source.replace(/\D/g, "");
  return (
    <div className="grid header-fields">
      <TextField
        name="number"
        label={received ? "Interní číslo" : "Číslo dokladu"}
        required
        defaultValue={number}
        onChange={received ? undefined : (e) => derive(e.target.value)}
      />
      {received && (
        <TextField
          name="document"
          label="Číslo dokladu dodavatele"
          required={!optional}
          onChange={(e) => derive(e.target.value)}
        />
      )}
      <TextField
        name="variableSymbol"
        label="Variabilní symbol"
        value={symbol ?? (digits.length <= 10 ? digits : "")}
        onChange={(e) => change(e.target.value)}
        slotProps={{ htmlInput: { inputMode: "numeric", maxLength: 10 } }}
      />
      <TextField name="bankAccount" label={received ? "Účet dodavatele" : "Bankovní účet"} />
    </div>
  );
});
const Lines = memo(function Lines({
  received,
  taxable,
  edit,
}: {
  received: boolean;
  taxable: boolean;
  edit: () => void;
}) {
  const [ids, set] = useState([1]);
  return (
    <>
      <div className="line-title">
        <h2>Položky faktury</h2>
        <Button
          startIcon={<Add />}
          data-action="add-item"
          disabled={ids.length >= 100}
          onClick={() => {
            set([...ids, Math.max(...ids) + 1]);
            edit();
          }}
        >
          Přidat položku
        </Button>
      </div>
      {ids.map((id) => (
        <div key={id} className={received ? "line received" : "line"}>
          {!received && (
            <TextField className="type" select name="kind" label="Druh" defaultValue="service" slotProps={select}>
              <option value="service">Služba</option>
              <option value="goods">Zboží</option>
            </TextField>
          )}
          <TextField className="description" name="description" label="Popis" required />
          <TextField
            name="quantity"
            label="Množství"
            type="number"
            required
            defaultValue={1}
            slotProps={{ htmlInput: { min: 1, step: 1 } }}
          />
          <TextField
            name="unitNet"
            label={taxable ? "Cena za MJ bez DPH" : "Cena za MJ v Kč"}
            slotProps={amount}
            required
          />
          <IconButton
            data-action="remove-item"
            aria-label="Odebrat položku"
            disabled={ids.length === 1}
            onClick={() => {
              set(ids.filter((n) => n !== id));
              edit();
            }}
          >
            <Delete />
          </IconButton>
        </div>
      ))}
    </>
  );
});
export function DocumentEditor({ page }: { page: Register }) {
  const {
    root,
    scope,
    today,
    workspace: { book, documents },
  } = useOutletContext<Context>();
  const close = useCloseOverlay(agendaPath(root, page));
  const [params] = useSearchParams();
  const received = page === "purchase" || page === "receivedAdvance";
  const direction = received ? "received" : "issued";
  const options = DocumentKind.options.filter((k) => received || !(k === "receipt" || k === "other"));
  const [kind, choose] = useState<DocumentKind>(
    () => options.find((k) => k === params.get("type")) ?? (isAdvance(page) ? "advance" : "invoice"),
  );
  const register = registerFor(direction, kind);
  const dates = useMemo(
    () => invoiceDates(today < profile.from ? profile.from : today > profile.through ? profile.through : today, 14),
    [today],
  );
  const number = useMemo(() => {
    try {
      return suggestNumber.run(book, register, documents.series);
    } catch {
      return "";
    }
  }, [book, register, documents.series]);
  const [supply, setSupply] = useState(dates.suppliedOn);
  const [withVat, toggleVat] = useState(true);
  const [file, attach] = useState<File>();
  const [reference, link] = useState(params.get("original") ?? "");
  const eligible = useMemo(() => availableReferences(book, direction, kind), [book, direction, kind]);
  const original = eligible.find((r) => r.id === reference);
  const linked = kind in linkedKind,
    simple = kind === "receipt" || kind === "other",
    ordinary = kind === "invoice";
  const taxable = received ? withVat : periodAt(book.company, supply).vatStatus === "payer";
  const read = (f: FormData) => readDocument(f, kind, direction);
  const { busy, error, form, submit, prompt, edit } = useDraft(
    scope,
    read,
    (ws, cmd) => {
      if (cmd.type === "settle") return agendaPath(root, page);
      const row = documentRows(ws.book).find(
        (r) => r.direction === direction && r.kind === kind && r.number === cmd.data.number,
      );
      return row ? rowLink(root, row) : agendaPath(root, register);
    },
    file,
  );
  const summary = useRef<HTMLOutputElement>(null);
  const pending = useRef(0);
  useEffect(() => () => cancelAnimationFrame(pending.current), []);
  const refresh = () => {
    edit();
    cancelAnimationFrame(pending.current);
    pending.current = requestAnimationFrame(() => {
      if (!summary.current || !form.current) return;
      const data = new FormData(form.current);
      let label = "Doplňte údaje pro výpočet částky";
      try {
        if (data.get("unitNet") || data.get("amount") || data.get("net"))
          label = previewDocument(book, readDocument(data, DocumentKind.parse(data.get("documentKind")), direction));
      } catch (e) {
        label = errorText(e);
      }
      summary.current.value = label;
    });
  };
  const changeType = (next: DocumentKind) => {
    link("");
    choose(next);
    setSupply(dates.suppliedOn);
    toggleVat(true);
  };
  return (
    <Editor data-document-editor>
      <form onSubmit={submit} ref={form} onChange={refresh}>
        <div className="heading">
          <h1>{received ? "Nový přijatý doklad" : "Nový vydaný doklad"}</h1>
          <Button startIcon={<Back />} data-action="close" disabled={busy} onClick={() => void close()}>
            Zpět
          </Button>
        </div>
        <Paper variant="outlined">
          <fieldset className="section" disabled={busy}>
            <TextField
              select
              label="Typ dokladu"
              name="documentKind"
              value={kind}
              onChange={(e) => changeType(e.target.value as DocumentKind)}
              slotProps={select}
            >
              {options.map((k) => (
                <option key={k} value={k}>
                  {kinds[k]}
                </option>
              ))}
            </TextField>
            {received && (
              <div className="attachment">
                <FilePicker
                  label={file ? "Změnit PDF" : "Připojit PDF"}
                  pick={(f) => {
                    attach(f);
                    edit();
                  }}
                />
                <span>{file?.name ?? "Originál dokladu · PDF do 5 MB"}</span>
                {file && (
                  <IconButton
                    aria-label="Odebrat PDF"
                    size="small"
                    onClick={() => {
                      attach(undefined);
                      edit();
                    }}
                  >
                    <Close fontSize="small" />
                  </IconButton>
                )}
              </div>
            )}
            {linked && (
              <>
                <TextField
                  select
                  label={
                    kind === "correction"
                      ? "Původní faktura"
                      : kind === "final"
                        ? "Daňový doklad k záloze"
                        : "Zálohová faktura"
                  }
                  name={kind === "final" ? "advanceIds" : "originalId"}
                  required
                  value={original?.id ?? ""}
                  onChange={(e) => link(e.target.value)}
                  slotProps={select}
                >
                  <option value="">Vyberte doklad</option>
                  {eligible.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.document ?? r.number} · {r.party.name} · {money(r.amount)} Kč
                    </option>
                  ))}
                </TextField>
                {!eligible.length && (
                  <Alert severity="info">
                    {kind === "correction"
                      ? "Nejdříve zaevidujte původní fakturu s DPH"
                      : kind === "final"
                        ? "Chybí dosud nevyúčtovaný daňový doklad k záloze"
                        : "Nejdříve zaevidujte zálohovou fakturu"}
                  </Alert>
                )}
                {kind === "final" && original && (
                  <div className="links" key={original.id}>
                    {eligible
                      .filter(
                        (r) => r.id !== original.id && r.rate === original.rate && sameParty(r.party, original.party),
                      )
                      .map((r) => (
                        <FormControlLabel
                          key={r.id}
                          control={<Checkbox name="advanceIds" value={r.id} />}
                          label={"Započíst také " + (r.document ?? r.number) + " · " + money(r.amount) + " Kč"}
                        />
                      ))}
                  </div>
                )}
              </>
            )}
            <PartnerFields key={original?.id ?? "new"} received={received} initial={original?.party} onEdit={refresh} />
          </fieldset>
          <fieldset className="section" disabled={busy}>
            <h2>Údaje dokladu</h2>
            <Identifiers key={register} received={received} number={number} optional={simple} />
            <div className="grid header-fields">
              <TextField
                type="date"
                name="issuedOn"
                label="Vystaveno"
                required
                defaultValue={dates.issuedOn}
                slotProps={day}
              />
              {received && (
                <TextField
                  type="date"
                  name="receivedOn"
                  label="Přijato"
                  required
                  defaultValue={dates.issuedOn}
                  slotProps={day}
                />
              )}
              {ordinary && (
                <TextField
                  type="date"
                  name="suppliedOn"
                  label="Datum plnění"
                  required
                  defaultValue={dates.suppliedOn}
                  slotProps={day}
                  onChange={(e) => {
                    const d = e.target.value;
                    if (d >= profile.from && d <= profile.through) setSupply(d);
                  }}
                />
              )}
              {linked && (
                <TextField
                  type="date"
                  name="taxableOn"
                  label={
                    kind === "advance-tax" ? "Přijetí úplaty" : kind === "correction" ? "Datum opravy" : "Datum plnění"
                  }
                  required
                  defaultValue={dates.suppliedOn}
                  slotProps={day}
                />
              )}
              {!simple && kind !== "advance-tax" && (
                <TextField
                  type="date"
                  name="dueOn"
                  label="Splatnost"
                  required={!linked}
                  defaultValue={dates.dueOn}
                  slotProps={day}
                />
              )}
            </div>
          </fieldset>
          <fieldset className="section" disabled={busy}>
            {ordinary ? (
              <Lines taxable={taxable} received={received} edit={refresh} />
            ) : (
              <>
                <h2>{kinds[kind]}</h2>
                <TextField
                  name="description"
                  label={kind === "correction" ? "Důvod opravy" : kind === "advance" ? "Účel zálohy" : "Popis"}
                  required
                />
                {kind === "correction" && (
                  <TextField select name="change" label="Směr opravy" defaultValue="decrease" slotProps={select}>
                    <option value="decrease">Snížení</option>
                    <option value="increase">Zvýšení</option>
                  </TextField>
                )}
                <TextField
                  name={linked ? "net" : "amount"}
                  label={
                    kind === "correction"
                      ? "Rozdíl základu bez znaménka v Kč"
                      : kind === "final"
                        ? "Celý základ před odečtením záloh v Kč"
                        : linked
                          ? "Základ daně v Kč"
                          : "Částka v Kč"
                  }
                  required
                  slotProps={amount}
                />
              </>
            )}
            <div className="grid">
              {linked || (ordinary && (received || taxable)) ? (
                <TextField
                  key={original?.id ?? kind}
                  select
                  name="rate"
                  label={received ? "DPH dodavatele" : "DPH"}
                  defaultValue={original?.rate ?? 21}
                  onChange={(e) => toggleVat(e.target.value !== "none")}
                  slotProps={select}
                >
                  {([21, 12] as const)
                    .filter((n) => !original?.rate || n === original.rate)
                    .map((n) => (
                      <option key={n} value={n}>
                        {n} %
                      </option>
                    ))}
                  {ordinary && received && <option value="none">Bez DPH</option>}
                </TextField>
              ) : (
                ordinary && <span className="help">Tuzemská faktura bez DPH</span>
              )}
              {ordinary && !received && (
                <TextField select name="precision" label="Zaokrouhlení celkem" defaultValue="haler" slotProps={select}>
                  <option value="haler">Na haléře</option>
                  <option value="koruna">Na celé koruny</option>
                </TextField>
              )}
            </div>
            <output className="summary" ref={summary}>
              Doplňte údaje pro výpočet částky
            </output>
            {(!ordinary || received) && (
              <span className="help">
                {kind === "advance"
                  ? "Výzva k úhradě bez zaúčtování a bez vlivu na DPH"
                  : "Pouze evidence dokladu bez zaúčtování a bez uplatnění odpočtu DPH"}
              </span>
            )}
            {error && <Alert severity="error">{error}</Alert>}
          </fieldset>
          <div className="actions">
            <Button disabled={busy} onClick={() => void close()}>
              Zrušit
            </Button>
            <LoaderButton loading={busy} disabled={linked && !original}>
              {ordinary && !received ? "Vystavit fakturu" : "Uložit doklad"}
            </LoaderButton>
          </div>
        </Paper>
      </form>
      {prompt}
    </Editor>
  );
}
