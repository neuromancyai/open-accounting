import { useWork } from "./WorkSession.js";
import { api } from "./state.js";
import type { BusinessLine, Activity } from "@open-accounting/ontology";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Checkbox, FormControlLabel, IconButton, Paper, TextField } from "@mui/material";
import Delete from "@mui/icons-material/DeleteOutline";
import Close from "@mui/icons-material/Close";
import Add from "@mui/icons-material/Add";
import Back from "@mui/icons-material/ArrowBack";
import { Link, useOutletContext, useSearchParams } from "react-router";
import {
  DocumentKind,
  documentRows,
  evidenceDirections,
  invoiceDates,
  periodAt,
  profile,
  sameParty,
  suggestNumber,
  type Book,
  type Direction,
  type EvidenceDocument,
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
import { documentDefaults, kinds, previewDocument, readDocument, registerFor, rowLink } from "./documentForm.js";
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
  initial,
}: {
  received: boolean;
  number: string;
  optional: boolean;
  initial?: ReturnType<typeof documentDefaults>;
}) {
  const [symbol, change] = useState<string | undefined>(initial?.variableSymbol);
  const [source, derive] = useState(initial?.number ?? (received ? "" : number));
  const digits = source.replace(/\D/g, "");
  return (
    <div className="grid header-fields">
      <TextField
        name="number"
        label={received ? "Interní číslo" : "Číslo dokladu"}
        required
        defaultValue={received ? number : (initial?.number ?? number)}
        onChange={received ? undefined : (e) => derive(e.target.value)}
      />
      {received && (
        <TextField
          name="document"
          label="Číslo dokladu dodavatele"
          defaultValue={initial?.number}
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
      <TextField
        name="bankAccount"
        label={received ? "Účet dodavatele" : "Bankovní účet"}
        defaultValue={initial?.bankAccount}
      />
    </div>
  );
});
const Lines = memo(function Lines({
  received,
  taxable,
  edit,
  initial,
  review,
}: {
  initial?: Partial<BusinessLine>[];
  review?: boolean;
  received: boolean;
  taxable: boolean;
  edit: () => void;
}) {
  const [ids, set] = useState(() => (initial?.length ? initial.map((_, i) => i + 1) : [1]));
  const nextId = useRef(ids.length + 1);
  return (
    <>
      <div className="line-title">
        <h2>Položky faktury</h2>
        <Button
          startIcon={<Add />}
          data-action="add-item"
          disabled={ids.length >= 100}
          onClick={() => {
            set([...ids, nextId.current++]);
            edit();
          }}
        >
          Přidat položku
        </Button>
      </div>
      {ids.map((id) => (
        <div key={id} className={received ? "line received" : "line"}>
          {!received && (
            <TextField
              className="type"
              select
              name="kind"
              label="Druh"
              required={review}
              defaultValue={initial?.[id - 1]?.kind ?? (review ? "" : "service")}
              slotProps={select}
            >
              {review && <option value="">Vyberte…</option>}
              <option value="service">Služba</option>
              <option value="goods">Zboží</option>
            </TextField>
          )}
          <TextField
            className="description"
            name="description"
            label="Popis"
            defaultValue={initial?.[id - 1]?.description}
            required
          />
          <TextField
            name="quantity"
            label="Množství"
            type="number"
            required
            defaultValue={initial?.[id - 1]?.quantity ?? (review ? "" : 1)}
            slotProps={{ htmlInput: { min: 1, step: 1 } }}
          />
          <TextField
            name="unitNet"
            defaultValue={initial?.[id - 1]?.unitNet}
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
    workspace: { book },
  } = useOutletContext<Context>();
  const [params] = useSearchParams();
  const id = params.get("supply");
  const evidenceId = params.get("evidence");
  const session = useWork();
  const { currentData: server, error } = api.useEvidenceQuery(scope, { skip: (!id && !evidenceId) || !!session.id });
  const currentData = session.detail?.projection?.evidence ?? server;
  if (evidenceId !== null) {
    if (evidenceId && !currentData && !error) return <p>Načítám podklad…</p>;
    const source = currentData?.documents.find((doc) => doc.id === evidenceId);
    const kind = DocumentKind.safeParse(source?.data.kind).data;
    const direction = page === "purchase" || page === "receivedAdvance" ? "received" : "issued";
    if (
      id ||
      !source ||
      !kind ||
      params.get("type") !== kind ||
      registerFor(direction, kind) !== page ||
      source.files.some((file) => currentData?.pendingFiles?.includes(file)) ||
      !evidenceDirections(source, book.company).includes(direction)
    )
      return (
        <Alert severity="warning">
          Tento podklad nelze použít pro vybraný doklad. <Link to={root + "/inbox"}>Zpět na podklady</Link>
        </Alert>
      );
    const fileName = currentData?.artifacts.find((f) => f.id === source.files[0])?.name;
    return <EditorForm key={page + kind + source.id} page={page} evidence={source} fileName={fileName} />;
  }
  if (id) {
    if (!currentData && !error) return <p>Načítám plnění…</p>;
    const from = currentData?.activities.find(
      (a) =>
        a.id === id &&
        a.kind === "supply" &&
        ((page === "invoice" && a.seller === book.company.ico) ||
          (page === "purchase" && a.buyer === book.company.ico)) &&
        a.date >= profile.from &&
        a.date <= profile.through,
    );
    if (!from || currentData?.documents.some((d) => d.generatedFrom === id))
      return <Alert severity="warning">Plnění není dostupné nebo už má fakturu</Alert>;
    return <EditorForm key={id} page={page} from={from} />;
  }
  return <EditorForm page={page} />;
}
function EditorForm({
  page,
  from,
  evidence,
  fileName,
}: {
  page: Register;
  from?: Activity;
  evidence?: EvidenceDocument;
  fileName?: string;
}) {
  const {
    root,
    scope,
    today,
    workspace: { book, documents, contacts },
  } = useOutletContext<Context>();
  const session = useWork();
  const back = evidence ? root + "/inbox/" + evidence.id : agendaPath(root, page);
  const close = useCloseOverlay(back);
  const [params] = useSearchParams();
  const received = page === "purchase" || page === "receivedAdvance";
  const direction = received ? "received" : "issued";
  const defaults = useMemo(() => evidence && documentDefaults(evidence.data, direction), [evidence, direction]);
  const ico = defaults?.ico ?? (received ? from?.seller : from?.buyer);
  const contact = ico ? contacts.find((c) => c.ico === ico) : undefined;
  const partner =
    defaults || ico
      ? {
          ico,
          name: defaults?.name || contact?.name || "",
          seat: contact?.seat ?? "",
          dic: defaults?.dic ?? contact?.dic ?? "",
          contactId: contact?.id,
        }
      : undefined;
  const options = DocumentKind.options.filter((k) => received || !(k === "receipt" || k === "other"));
  const [kind, choose] = useState<DocumentKind>(() =>
    from ? "invoice" : (options.find((k) => k === params.get("type")) ?? (isAdvance(page) ? "advance" : "invoice")),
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
  const [supply, setSupply] = useState(defaults?.taxableOn || from?.date || dates.suppliedOn);
  const [withVat, toggleVat] = useState(true);
  const [file, attach] = useState<File>();
  const [reference, link] = useState(params.get("original") ?? "");
  const eligible = useMemo(() => {
    const refs = availableReferences(book, direction, kind);
    return evidence
      ? refs.filter((ref) => evidenceDirections(evidence, book.company, ref.party).includes(direction))
      : refs;
  }, [book, direction, kind, evidence]);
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
    from ? { supplyId: from.id } : evidence ? { evidenceId: evidence.id } : undefined,
  );
  const summary = useRef<HTMLOutputElement>(null);
  const pending = useRef(0);
  const updatePreview = useCallback(() => {
    if (!summary.current || !form.current) return;
    const data = new FormData(form.current);
    let label = "Doplňte údaje pro výpočet částky";
    try {
      if (data.get("unitNet") || data.get("amount") || data.get("net"))
        label = previewDocument(
          book,
          readDocument(data, evidence ? kind : DocumentKind.parse(data.get("documentKind")), direction),
        );
    } catch (e) {
      label = errorText(e);
    }
    summary.current.value = label;
  }, [book, form, direction, evidence, kind]);
  useEffect(() => {
    if (evidence && form.current?.matches(":valid")) updatePreview();
  }, [evidence, form, updatePreview]);
  useEffect(() => () => cancelAnimationFrame(pending.current), []);
  const refresh = () => {
    edit();
    cancelAnimationFrame(pending.current);
    pending.current = requestAnimationFrame(updatePreview);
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
          {evidence && (
            <Alert severity="info" sx={{ overflowWrap: "anywhere" }}>
              Podklad <Link to={back}>{fileName ?? evidence.data.number ?? kinds[kind]}</Link>
              {defaults?.amount && " · " + money(defaults.amount) + " Kč"}
              <br />
              Zkontrolujte předvyplněné údaje. Při uložení se doklad propojí s podkladem.
            </Alert>
          )}
          {from && (
            <Alert severity="info">
              Plnění {from.number} · Při uložení se ověří strany, datum plnění a shoda položek
            </Alert>
          )}
          <fieldset className="section" disabled={busy}>
            <TextField
              select
              label="Typ dokladu"
              name="documentKind"
              disabled={!!evidence}
              value={kind}
              onChange={(e) => changeType(e.target.value as DocumentKind)}
              slotProps={select}
            >
              {(from ? options.filter((k) => k === "invoice") : options).map((k) => (
                <option key={k} value={k}>
                  {kinds[k]}
                </option>
              ))}
            </TextField>
            {received && !session.id && !evidence && (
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
            <PartnerFields
              key={original?.id ?? "new"}
              received={received}
              initial={original?.party ?? partner}
              onEdit={refresh}
            />
          </fieldset>
          <fieldset className="section" disabled={busy}>
            <h2>Údaje dokladu</h2>
            <Identifiers key={register} received={received} number={number} optional={simple} initial={defaults} />
            <div className="grid header-fields">
              <TextField
                type="date"
                name="issuedOn"
                label="Vystaveno"
                required
                defaultValue={defaults?.issuedOn ?? dates.issuedOn}
                slotProps={day}
              />
              {received && (
                <TextField
                  type="date"
                  name="receivedOn"
                  label="Přijato"
                  required
                  defaultValue={evidence ? "" : dates.issuedOn}
                  slotProps={day}
                />
              )}
              {ordinary && (
                <TextField
                  type="date"
                  name="suppliedOn"
                  label="Datum plnění"
                  required
                  defaultValue={defaults?.taxableOn ?? from?.date ?? dates.suppliedOn}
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
                  defaultValue={defaults ? (kind === "final" ? defaults.taxableOn : "") : dates.suppliedOn}
                  slotProps={day}
                />
              )}
              {!simple && kind !== "advance-tax" && (
                <TextField
                  type="date"
                  name="dueOn"
                  label="Splatnost"
                  required={!linked}
                  defaultValue={defaults?.dueOn ?? dates.dueOn}
                  slotProps={day}
                />
              )}
            </div>
          </fieldset>
          <fieldset className="section" disabled={busy}>
            {ordinary ? (
              <Lines
                initial={defaults?.lines ?? from?.lines}
                review={!!evidence}
                taxable={taxable}
                received={received}
                edit={refresh}
              />
            ) : (
              <>
                <h2>{kinds[kind]}</h2>
                <TextField
                  name="description"
                  label={kind === "correction" ? "Důvod opravy" : kind === "advance" ? "Účel zálohy" : "Popis"}
                  defaultValue={kind === "correction" ? undefined : defaults?.description}
                  required
                />
                {kind === "correction" && (
                  <TextField
                    select
                    name="change"
                    label="Směr opravy"
                    required={!!evidence}
                    defaultValue={evidence ? "" : "decrease"}
                    slotProps={select}
                  >
                    {evidence && <option value="">Vyberte…</option>}
                    <option value="decrease">Snížení</option>
                    <option value="increase">Zvýšení</option>
                  </TextField>
                )}
                <TextField
                  name={linked ? "net" : "amount"}
                  defaultValue={linked ? undefined : defaults?.amount}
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
                  defaultValue={original?.rate ?? (defaults ? (defaults.rate ?? "") : 21)}
                  required={!!evidence}
                  onChange={(e) => toggleVat(e.target.value !== "none")}
                  slotProps={select}
                >
                  {evidence && !original?.rate && <option value="">Vyberte…</option>}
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
              {session.id ? "Uložit do návrhu" : ordinary && !received ? "Vystavit fakturu" : "Uložit doklad"}
            </LoaderButton>
          </div>
        </Paper>
      </form>
      {prompt}
    </Editor>
  );
}
