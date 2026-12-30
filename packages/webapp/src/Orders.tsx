import { useMemo, useState, type FormEvent } from "react";
import { Link, NavLink, useNavigate, useSearchParams } from "react-router";
import { Button, TextField, IconButton, Chip } from "@mui/material";
import Add from "@mui/icons-material/Add";
import Remove from "@mui/icons-material/Close";
import OrderIcon from "@mui/icons-material/AssignmentOutlined";
import DeliveryIcon from "@mui/icons-material/LocalShippingOutlined";
import SupplyIcon from "@mui/icons-material/Inventory2Outlined";
import {
  commercialRole,
  invoicedSupply,
  tradeHistory,
  DateOnly,
  remainingQuantity,
  czk,
  minor,
  profile,
  documentRows,
  type Activity,
  type BusinessEvent,
  type BusinessLine,
} from "@open-accounting/ontology";
import { date, money } from "./display.js";
import { rowLink } from "./documentForm.js";
import { segments } from "./paths.js";
import {
  EvidenceView,
  MasterDetail,
  labels,
  docLabel,
  eventLabel,
  eventNames,
  roles,
  select,
  type Desk,
} from "./EvidenceView.js";

const tabs = { all: "Vše", order: "Objednávky", delivery: "Dodání", supply: "Plnění" };
const types = ["order", "delivery", "supply"] as const;
const icons = { order: OrderIcon, delivery: DeliveryIcon, supply: SupplyIcon };
export function Orders() {
  return <EvidenceView page="orders">{(desk) => <Trade desk={desk} />}</EvidenceView>;
}

function Trade({ desk }: { desk: Desk }) {
  const { root, workspace, state, item, readonly } = desk;
  const [params] = useSearchParams();
  const [search, filter] = useState("");
  const path = root + "/orders";
  const ico = workspace.book.company.ico;
  const active = state.activities.find((a) => a.id === item);
  const tab = types.find((k) => k === params.get("kind")) ?? "all";
  const source = state.activities.find((a) => a.id === params.get("from"));
  const list = useMemo(
    () =>
      state.activities
        .filter(
          (a) =>
            (tab === "all" || tab === a.kind) &&
            [a.seller, a.buyer, a.number, ...a.lines.map((l) => l.description)]
              .join(" ")
              .toLocaleLowerCase("cs")
              .includes(search.toLocaleLowerCase("cs")),
        )
        .reverse(),
    [tab, state.activities, search],
  );
  return (
    <MasterDetail
      title="Objednávky"
      tools={
        !readonly && (
          <Button variant="contained" component={Link} to={path + "/new"} startIcon={<Add />}>
            Nová objednávka
          </Button>
        )
      }
      back={path}
      list={
        <>
          <div className="filters">
            <div className="choices">
              {(["all", ...types] as const).map((k) => (
                <Button key={k} component={Link} to={path + "?kind=" + k} aria-pressed={tab === k}>
                  {tabs[k]}
                </Button>
              ))}
            </div>
            <TextField
              size="small"
              type="search"
              label="Číslo, IČO nebo položka"
              value={search}
              onChange={(e) => filter(e.target.value)}
            />
          </div>
          {list.map((a) => {
            const Icon = icons[a.kind];
            const role = commercialRole(a, ico);
            return (
              <NavLink className="entry" to={path + "/" + a.id} key={a.id}>
                <span className="icon">
                  <Icon fontSize="small" />
                </span>
                <div>
                  <strong>{eventLabel(a)}</strong>
                  <small>
                    {date(a.date)} ·{" "}
                    {role === "buyer"
                      ? "Nákup od " + a.seller
                      : role === "seller"
                        ? "Prodej pro " + a.buyer
                        : a.seller + " → " + a.buyer}
                  </small>
                </div>
                <b>{total(a)} Kč</b>
              </NavLink>
            );
          })}
          {!list.length && (
            <div className="empty">
              <h3>{search ? "Žádná shoda" : "Zatím bez záznamů"}</h3>
              <p>Objednávku, dodání i plnění můžete zadat samostatně</p>
            </div>
          )}
        </>
      }
    >
      {item === "new" && !readonly ? (
        (params.has("from") && !source) ||
        (params.has("document") &&
          !state.documents.some((d) => d.id === params.get("document") && d.status !== "archived" && !d.unresolved?.length)) ? (
          <p>Zdroj není dostupný</p>
        ) : (
          <Create key={params.toString()} desk={desk} source={source} initial={tab === "all" ? "order" : tab} />
        )
      ) : active ? (
        <Detail key={active.id} desk={desk} event={active} />
      ) : item ? (
        <p>Záznam není dostupný</p>
      ) : null}
    </MasterDetail>
  );
}
const total = (a: Activity) => money(czk(a.lines.reduce((sum, l) => sum + BigInt(l.quantity) * minor(l.unitNet), 0n)));
function Create({ desk, source, initial }: { desk: Desk; source?: Activity; initial: BusinessEvent["kind"] }) {
  const { workspace, state, today, root, save, busy } = desk;
  const navigate = useNavigate();
  const [kind, pick] = useState(
    source ? (source.kind === "delivery" || initial === "supply" ? "supply" : "delivery") : initial,
  );
  const [params] = useSearchParams();
  const evidence = state.documents.find((d) => d.id === params.get("document"));
  const [ids, set] = useState([1]);
  const ico = workspace.book.company.ico;
  const [seller, setSeller] = useState(
    source?.seller ?? (evidence?.data.seller || (evidence?.data.buyer === ico ? "" : ico)),
  );
  const [buyer, setBuyer] = useState(source?.buyer ?? evidence?.data.buyer ?? "");
  const remaining = source?.lines
    .map((l, i) => ({ line: l, index: i, left: remainingQuantity(state.activities, source.id, i) }))
    .filter((l) => l.left);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const read = (k: string) => String(form.get(k) ?? "").trim();
    const lines: BusinessLine[] =
      source && remaining
        ? remaining
            .map(({ line, index }) => ({
              ...line,
              from: { id: source.id, line: index },
              quantity: Number(read("quantity" + index)),
            }))
            .filter((l) => l.quantity > 0)
        : ids.map((i) => ({
            description: read("description" + i),
            quantity: Number(read("quantity" + i)),
            unitNet: read("price" + i).replace(",", "."),
            kind: read("type" + i) === "goods" ? "goods" : "service",
          }));
    const result = await save({
      type: "register",
      document: evidence?.id,
      event: { kind, number: read("reference"), date: read("date"), seller, buyer, lines },
    });
    if (result) void navigate(root + "/orders/" + result, { replace: true });
  }
  return (
    <form data-event-form onSubmit={submit}>
      <fieldset disabled={busy} className="body stack">
        <div className="row">
          <h2>{source ? "Navázat na " + eventLabel(source) : "Nový záznam"}</h2>
          <Button component={Link} to={root + "/orders/" + (source?.id ?? "")}>
            Zrušit
          </Button>
        </div>
        {evidence && (
          <p>
            Vznikne vazba na podklad <Link to={root + "/inbox/" + evidence.id}>{docLabel(evidence, state)}</Link>
          </p>
        )}
        {!source && !evidence && (
          <div className="choices">
            {types.map((k) => (
              <Button key={k} onClick={() => pick(k)} aria-pressed={kind === k}>
                {eventNames[k]}
              </Button>
            ))}
          </div>
        )}
        <div className="grid">
          <TextField
            name="reference"
            defaultValue={
              kind === "order" ? evidence?.data.orderReference || evidence?.data.number : evidence?.data.number
            }
            label={"Číslo · " + eventNames[kind]}
            required
            slotProps={{ htmlInput: { maxLength: 64 } }}
          />
          <TextField
            name="date"
            type="date"
            label="Datum"
            required
            defaultValue={DateOnly.safeParse(evidence?.data.date).data ?? today}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            label="IČO dodavatele"
            name="seller"
            required
            value={seller}
            onChange={(e) => setSeller(e.target.value)}
            slotProps={{ htmlInput: { pattern: "[0-9]{8}", maxLength: 8, readOnly: !!source } }}
          />
          <TextField
            label="IČO odběratele"
            name="buyer"
            required
            value={buyer}
            onChange={(e) => setBuyer(e.target.value)}
            slotProps={{ htmlInput: { pattern: "[0-9]{8}", maxLength: 8, readOnly: !!source } }}
          />
        </div>
        {!source && (
          <div className="row">
            <small>Naše role · {roles[commercialRole({ seller, buyer }, ico)]}</small>
            <Button
              onClick={() => {
                setBuyer(seller);
                setSeller(buyer);
              }}
            >
              Prohodit strany
            </Button>
          </div>
        )}
        <section className="stack">
          <h3>Položky</h3>
          {remaining ? (
            <>
              <p>Uveďte množství pro tento záznam. Nulové množství položku vynechá.</p>
              {remaining.map(({ line, index, left }) => (
                <div key={index} className="row">
                  <div>
                    <strong>{line.description}</strong>
                    <p>
                      Zbývá {left} z {line.quantity} · {money(czk(minor(line.unitNet)))} Kč za jednotku
                    </p>
                  </div>
                  <TextField
                    name={"quantity" + index}
                    label="Množství"
                    type="number"
                    defaultValue={left}
                    required
                    sx={{ maxWidth: 145 }}
                    slotProps={{ htmlInput: { min: 0, max: left, step: 1 } }}
                  />
                </div>
              ))}
            </>
          ) : (
            <>
              {ids.map((i) => (
                <div key={i} className="tint">
                  <div className="row">
                    <TextField name={"description" + i} required label="Popis položky" sx={{ flex: 1 }} />
                    {ids.length > 1 && (
                      <IconButton aria-label="Odebrat položku" onClick={() => set(ids.filter((id) => id !== i))}>
                        <Remove />
                      </IconButton>
                    )}
                  </div>
                  <div className="grid">
                    <TextField {...select} name={"type" + i} label="Druh" defaultValue="goods">
                      <option value="goods">Zboží</option>
                      <option value="service">Služba</option>
                    </TextField>
                    <TextField
                      name={"quantity" + i}
                      type="number"
                      label="Množství"
                      required
                      defaultValue={1}
                      slotProps={{ htmlInput: { min: 1, step: 1 } }}
                    />
                    <TextField
                      name={"price" + i}
                      label="Cena za jednotku bez DPH v Kč"
                      required
                      className="wide"
                      slotProps={{ htmlInput: { inputMode: "decimal" } }}
                    />
                  </div>
                </div>
              ))}
              <div>
                <Button
                  startIcon={<Add />}
                  disabled={ids.length >= 100}
                  onClick={() => set([...ids, Math.max(...ids) + 1])}
                >
                  Přidat položku
                </Button>
              </div>
            </>
          )}
        </section>
        <div className="row">
          <small>Bez zápisu do deníku</small>
          <Button variant="contained" type="submit" disabled={busy || remaining?.length === 0}>
            Uložit záznam
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
function Detail({ desk, event: a }: { desk: Desk; event: Activity }) {
  const {
    state,
    root,
    workspace: { book },
    readonly,
    save,
    busy,
    today,
  } = desk;
  const navigate = useNavigate();
  const path = root + "/orders/";
  const role = commercialRole(a, book.company.ico);
  const remaining = a.lines.map((l, i) => remainingQuantity(state.activities, a.id, i));
  const { parents, children } = useMemo(() => tradeHistory(state.activities, a), [state.activities, a]);
  const related = new Set([a.id, ...children.map((c) => c.id)]);
  const linked = state.documents.filter((d) => d.links.some((l) => l.type === "activity" && related.has(l.id)));
  const rows = useMemo(() => documentRows(book), [book]);
  const formats =
    a.kind === "order"
      ? (["order", "order-confirmation"] as const)
      : a.kind === "delivery"
        ? (["delivery-note"] as const)
        : [];
  const available = formats.filter((f) => !linked.some((d) => d.generatedFrom === a.id && d.data.kind === f));
  const [format, pick] = useState<(typeof formats)[number]>();
  const invoice = linked.find((d) => d.data.kind === "invoice" && d.links.some((l) => l.type === "record"));
  const issued = role === "seller";
  async function generate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!format) return;
    const data = new FormData(e.currentTarget);
    const result = await save({
      type: "generate",
      format,
      number: String(data.get("number")),
      date: String(data.get("date")),
      activity: a.id,
    });
    if (result) void navigate(root + "/inbox/" + result);
  }
  return (
    <>
      <div className="row">
        <h2>{eventLabel(a)}</h2>
        <Chip size="small" label={roles[role]} />
      </div>
      <p>
        {date(a.date)} · Dodavatel {a.seller} → Odběratel {a.buyer}
      </p>
      <div className="lines">
        {a.lines.map((l, i) => (
          <div className="row" key={i}>
            <div>
              <strong>{l.description}</strong>
              <p>
                {l.quantity} × {money(czk(minor(l.unitNet)))} Kč
              </p>
            </div>
            {a.kind !== "supply" && <Chip size="small" label={"Zbývá " + remaining[i] + " z " + l.quantity} />}
          </div>
        ))}
      </div>
      <div className="row">
        <small>Celkem bez DPH</small>
        <strong>{total(a)} Kč</strong>
      </div>
      {!readonly && a.kind !== "supply" && remaining.some(Boolean) && (
        <div className="inline">
          {a.kind === "order" && (
            <Button variant="contained" component={Link} to={path + "new?kind=delivery&from=" + a.id}>
              Zaznamenat dodání
            </Button>
          )}
          <Button variant="outlined" component={Link} to={path + "new?kind=supply&from=" + a.id}>
            Zaznamenat plnění
          </Button>
        </div>
      )}
      {!readonly &&
        a.kind === "supply" &&
        !invoice &&
        !invoicedSupply(state, a.id) &&
        (issued || role === "buyer") &&
        (a.date >= profile.from && a.date <= profile.through ? (
          <div>
            <Button
              variant="contained"
              component={Link}
              to={root + "/" + (issued ? segments.invoice : segments.purchase) + "/new?supply=" + a.id}
            >
              {issued ? "Vystavit fakturu" : "Přijmout fakturu"}
            </Button>
          </div>
        ) : (
          <p>Datum plnění je mimo aktuální účetní období</p>
        ))}
      {(parents.length > 0 || children.length > 0) && (
        <section className="stack">
          <h3>Průběh obchodu</h3>
          {[...parents, ...children].map((b) => (
            <div className="row" key={b.id}>
              <Link to={path + b.id}>{eventLabel(b)}</Link>
              <small>
                {parents.includes(b) ? "Zdroj" : "Navazuje"} · {date(b.date)}
              </small>
            </div>
          ))}
        </section>
      )}
      <section className="stack">
        <h3>Dokumenty · {linked.length}</h3>
        {linked.map((d) => {
          const row = rows.find((r) => d.links.some((l) => l.type === "record" && l.id === r.id));
          return (
            <div key={d.id} className="row">
              <Link to={root + "/inbox/" + d.id}>{docLabel(d, state)}</Link>
              {row ? (
                <Link to={rowLink(root, row)}>Otevřít doklad</Link>
              ) : (
                <small>{d.generatedFrom ? "Vygenerováno" : "Připojeno"}</small>
              )}
            </div>
          );
        })}
        {!readonly && (
          <>
            <div className="inline">
              {available.map((f) => (
                <Button key={f} variant="outlined" onClick={() => pick(f)}>
                  {labels[f]}
                </Button>
              ))}
              <Button component={Link} to={root + "/inbox"}>
                Přejít na podklady
              </Button>
            </div>
            {format && (
              <form key={format} className="tint" onSubmit={generate}>
                <h3>{labels[format]}</h3>
                <div className="grid">
                  <TextField name="number" label="Číslo" required defaultValue={a.number} />
                  <TextField
                    name="date"
                    required
                    label="Datum"
                    type="date"
                    defaultValue={format === "order-confirmation" ? today : a.date}
                    slotProps={{ inputLabel: { shrink: true } }}
                  />
                </div>
                <div className="row">
                  <Button onClick={() => pick(undefined)}>Zrušit</Button>
                  <Button disabled={busy} variant="contained" type="submit">
                    Vytvořit dokument
                  </Button>
                </div>
              </form>
            )}
          </>
        )}
      </section>
    </>
  );
}
