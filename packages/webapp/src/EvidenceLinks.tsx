import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Button, TextField } from "@mui/material";
import { styled } from "@mui/material/styles";
import Add from "@mui/icons-material/AddRounded";
import Attach from "@mui/icons-material/LinkRounded";
import {
  canLink,
  evidenceDirections,
  primaryEvidenceTarget,
  sameTarget,
  type DocumentRow,
  type EvidenceDocument,
  type EvidenceKind,
  type EvidenceUsage,
} from "@open-accounting/ontology";
import { labels, eventLabel, select, type Desk } from "./EvidenceView.js";
import { registerFor, rowLink } from "./documentForm.js";
import { agendaPath } from "./paths.js";

const actions = {
  order: ["Založit objednávku", "Přiřadit k objednávce"],
  delivery: ["Zaznamenat dodání", "Přiřadit k dodání"],
  invoice: ["Založit fakturu", "Přiřadit k faktuře"],
  advance: ["Založit zálohovou fakturu", "Přiřadit k zálohové faktuře"],
  "advance-tax": ["Založit daňový doklad k přijaté platbě", "Přiřadit k daňovému dokladu k přijaté platbě"],
  final: ["Založit vyúčtovací fakturu", "Přiřadit k vyúčtovací faktuře"],
  correction: ["Založit opravný daňový doklad", "Přiřadit k opravnému daňovému dokladu"],
  receipt: ["Založit účtenku", "Přiřadit k účtence"],
  other: ["Založit jiný přijatý doklad", "Přiřadit k jinému přijatému dokladu"],
} as const;
const ActionList = styled("div")({
  display: "grid",
  gap: 8,
  gridTemplateColumns: "minmax(0, 1fr)",
  "& .MuiButton-root": { minHeight: 38 },
  "& .directions": { display: "flex", gap: 8 },
  "@media(max-width:600px)": { "& .directions": { flexDirection: "column" } },
});

type Props = {
  children?: ReactNode;
  desk: Desk;
  rows: DocumentRow[];
  doc: EvidenceDocument;
  kind: EvidenceKind;
  used?: EvidenceUsage;
  locked: boolean;
  disabled: boolean;
};

export function Connections({ desk, rows, doc, kind, used, locked, disabled, children }: Props) {
  const {
    root,
    state,
    save,
    workspace: { book },
  } = desk;
  const [panel, show] = useState<"assign" | "direction" | null>(null);
  const [chosen, pick] = useState("");
  const [reason, why] = useState("");
  const primary = useMemo(() => primaryEvidenceTarget(kind), [kind]);
  const links = used?.links ?? doc.links;
  const options = useMemo(
    () => [
      ...state.activities.map((a) => ({
        type: "activity" as const,
        id: a.id,
        kind: a.kind,
        label: eventLabel(a),
        path: root + "/orders/" + a.id,
      })),
      ...rows.map((r) => ({
        type: "record" as const,
        id: r.id,
        kind: r.kind,
        row: r,
        label: labels[r.kind] + " " + (r.document || r.number) + " · " + r.party.name,
        path: rowLink(root, r),
      })),
    ],
    [state.activities, rows, root],
  );
  const source = useMemo(() => (kind === doc.data.kind ? doc : { ...doc, data: { ...doc.data, kind } }), [doc, kind]);
  const existing =
    primary &&
    links.some(
      (target) =>
        target.type === primary.type &&
        options.some((option) => option.kind === primary.kind && sameTarget(target, option)),
    );
  const directions = primary?.type === "record" ? evidenceDirections(source, book.company) : [];
  const destinations =
    primary?.type === "activity"
      ? [{ label: actions[primary.kind][0], path: root + "/orders/new?kind=" + primary.kind + "&document=" + doc.id }]
      : primary?.type === "record"
        ? directions.map((direction) => {
            const invoice = primary.kind === "invoice" || primary.kind === "advance" || primary.kind === "final";
            const prefix = direction === "issued" ? (invoice ? "Vydaná" : "Vydaný") : invoice ? "Přijatá" : "Přijatý";
            return {
              label: prefix + " " + labels[primary.kind].toLocaleLowerCase("cs"),
              path:
                agendaPath(root, registerFor(direction, primary.kind)) +
                "/new?type=" +
                primary.kind +
                "&evidence=" +
                doc.id,
            };
          })
        : [];
  // A financial document is assigned to its record first. Trade history is a separate, optional relationship.
  const secondary = existing && primary?.type === "record";
  const candidates = useMemo(
    () =>
      locked || !primary
        ? []
        : options.filter((option) => {
            if (secondary) {
              if (option.type !== "activity") return false;
            } else if (option.type !== primary.type || option.kind !== primary.kind) return false;
            if (links.some((target) => sameTarget(target, option))) return false;
            const records = option.type === "record" ? [option.row] : rows;
            if (!canLink(source, option, state, { ico: book.company.ico, records })) return false;
            return (
              option.type !== "record" ||
              evidenceDirections(source, book.company, option.row.party).includes(option.row.direction)
            );
          }),
    [locked, primary, options, secondary, links, source, book.company, state, rows],
  );
  const selected = candidates.find((option) => option.id === chosen);
  const assign = secondary ? "Propojit s obchodní událostí" : primary && actions[primary.kind][1];
  const connect = async (propose: boolean) => {
    if (!selected || disabled || locked) return;
    const target = { type: selected.type, id: selected.id };
    if (
      await save(
        propose ? { type: "propose", document: doc.id, target, reason } : { type: "link", document: doc.id, target },
      )
    ) {
      pick("");
      why("");
      show(null);
    }
  };
  return (
    <section className="stack">
      <h3>Vazby</h3>
      {children}
      {links.map((l) => {
        const t = options.find((o) => sameTarget(o, l));
        const attachment = l.type === "record" && l.id === doc.attachedTo;
        const shared = !doc.links.some((target) => sameTarget(target, l));
        return (
          <div className="row" key={l.id}>
            {t ? <Link to={t.path}>{t.label}</Link> : l.id}
            {attachment ? <small>Příloha</small> : shared && <small>Přes společný soubor</small>}
            {!locked &&
              !shared &&
              !attachment &&
              l.id !== doc.generatedFrom &&
              !(doc.generatedFrom && doc.data.kind === "invoice" && l.type === "record") && (
                <Button disabled={disabled} onClick={() => void save({ type: "unlink", document: doc.id, target: l })}>
                  Odpojit
                </Button>
              )}
          </div>
        );
      })}
      {state.proposals
        .filter((p) => p.document === doc.id && p.status === "pending")
        .map((p) => (
          <div className="tint" key={p.id}>
            <strong>Návrh · {options.find((o) => sameTarget(o, p.target))?.label}</strong>
            <p>{p.reason}</p>
            {!locked && (
              <div className="inline">
                {[true, false].map((accept) => (
                  <Button
                    disabled={disabled}
                    key={String(accept)}
                    onClick={() => void save({ type: "decide", proposal: p.id, accept })}
                  >
                    {accept ? "Přijmout návrh" : "Odmítnout"}
                  </Button>
                ))}
              </div>
            )}
          </div>
        ))}
      {!locked && !primary && !links.length && <p>Pro propojení nejprve zvolte typ dokumentu</p>}
      {!locked && primary && (!existing || candidates.length > 0) && (
        <ActionList>
          {!existing &&
            (destinations.length === 1 ? (
              <Button
                fullWidth
                variant="outlined"
                disabled={disabled}
                startIcon={<Add />}
                component={Link}
                to={destinations[0].path}
              >
                {actions[primary.kind][0]}
              </Button>
            ) : (
              <Button
                fullWidth
                variant="outlined"
                startIcon={<Add />}
                disabled={disabled || !destinations.length}
                aria-expanded={panel === "direction"}
                onClick={() => show(panel === "direction" ? null : "direction")}
              >
                {actions[primary.kind][0]}
              </Button>
            ))}
          {panel === "direction" && destinations.length > 1 && (
            <div className="directions">
              {destinations.map((choice) => (
                <Button
                  key={choice.path}
                  fullWidth
                  variant="outlined"
                  disabled={disabled}
                  component={Link}
                  to={choice.path}
                >
                  {choice.label}
                </Button>
              ))}
            </div>
          )}
          <Button
            fullWidth
            variant="outlined"
            startIcon={<Attach />}
            disabled={disabled || !candidates.length}
            aria-expanded={panel === "assign"}
            onClick={() => show(panel === "assign" ? null : "assign")}
          >
            {assign}
          </Button>
          {disabled ? (
            <small>Pro změnu vazeb nejprve uložte nebo zahoďte úpravy</small>
          ) : !existing && !destinations.length ? (
            <small>
              {doc.attachedTo
                ? "Soubor je již přílohou jiného dokladu"
                : "Založit lze pouze tuzemský doklad v Kč pro tento subjekt"}
            </small>
          ) : null}
        </ActionList>
      )}
      {!locked && panel === "assign" && candidates.length > 0 && (
        <>
          <TextField
            {...select}
            disabled={disabled}
            label="Propojit s"
            value={selected?.id ?? ""}
            onChange={(e) => pick(e.target.value)}
          >
            <option value="">Vyberte záznam</option>
            {candidates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </TextField>
          {selected && (
            <>
              <TextField
                disabled={disabled}
                label="Odůvodnění návrhu"
                value={reason}
                onChange={(e) => why(e.target.value)}
              />
              <div className="inline">
                <Button variant="outlined" disabled={disabled} onClick={() => void connect(false)}>
                  Propojit
                </Button>
                <Button disabled={disabled || !reason.trim()} onClick={() => void connect(true)}>
                  Navrhnout propojení
                </Button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
