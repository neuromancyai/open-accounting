import { useWork } from "./WorkSession.js";
import { GlobalStyles } from "@mui/material";
import { czk, minor } from "@open-accounting/ontology";
import { useLayoutEffect, useState, useRef, type ReactNode } from "react";
import { useOutletContext, useParams, Link } from "react-router";
import { Alert, Button, LinearProgress, Paper } from "@mui/material";
import { styled } from "@mui/material/styles";
import Back from "@mui/icons-material/ArrowBack";
import type {
  Activity,
  DocumentRow,
  EvidenceAction,
  EvidenceDocument,
  EvidenceState,
  EvidenceTarget,
} from "@open-accounting/ontology";
import { api, useAppDispatch } from "./state.js";
import { type Context, Heading } from "./Workspace.js";
import { PageTitle } from "./layout.js";
import { errorText } from "./messages.js";
import { toUpload } from "./DocumentFiles.js";
import { kinds } from "./documentForm.js";
import { date, money } from "./display.js";
import { border, theme } from "./theme.js";
export const labels = {
  unknown: "Typ neurčen",
  order: "Objednávka",
  "order-confirmation": "Potvrzení objednávky",
  "delivery-note": "Dodací list",
  ...kinds,
};
export const eventNames = { order: "Objednávka", delivery: "Dodání", supply: "Plnění" };
export const eventLabel = (a: Activity) => eventNames[a.kind] + " " + a.number;
export function targetLabel(target: EvidenceTarget, state: EvidenceState, records: DocumentRow[]) {
  if (target.type === "activity") {
    const activity = state.activities.find((a) => a.id === target.id);
    return activity ? eventLabel(activity) : target.id;
  }
  const row = records.find((r) => r.id === target.id);
  return row ? labels[row.kind] + " " + (row.document || row.number) : target.id;
}
export const docLabel = (d: EvidenceDocument, state: EvidenceState) =>
  d.data.number
    ? labels[d.data.kind] + " " + d.data.number
    : state.artifacts.find((f) => d.files.includes(f.id))?.name || labels[d.data.kind];
export const roles = {
  buyer: "Odběratel",
  seller: "Dodavatel",
  issued: "Vydaný",
  received: "Přijatý",
  unknown: "Neurčeno",
  external: "Cizí subjekty",
  internal: "Interní",
};
export const select = { select: true, slotProps: { select: { native: true }, inputLabel: { shrink: true } } } as const;
export type Desk = Context & {
  state: EvidenceState;
  busy: boolean;
  readonly: boolean;
  item?: string;
  notice?: ReactNode;
  save: (a: EvidenceAction) => Promise<string | undefined>;
  upload: (files: File[]) => Promise<void>;
  fail: (message: string) => void;
};
export function EvidenceView({ page, children }: { page: "inbox" | "orders"; children: (desk: Desk) => ReactNode }) {
  const context = useOutletContext<Context>();
  const { scope, workspace } = context;
  const { item } = useParams();
  const session = useWork();
  const {
    currentData: server,
    error,
    refetch,
  } = api.useEvidenceQuery(scope, {
    skip: !!session.id,
    refetchOnMountOrArgChange: page === "inbox",
  });
  const state = session.detail?.projection?.evidence ?? server;
  const dispatch = useAppDispatch();
  const [send] = api.useProcessEvidenceMutation({ selectFromResult: () => ({}) });
  const [message, fail] = useState("");
  const [busy, working] = useState(false);
  const [stale, conflict] = useState(false);
  const workingRef = useRef(false);
  const retry = useRef<{ key: string; id: string } | undefined>(undefined);
  const write = async (input: EvidenceAction | File) => {
    if (!state) return;
    const key = input instanceof File ? "" : JSON.stringify([state.history.length, input]);
    if (!key || retry.current?.key !== key) retry.current = { key, id: crypto.randomUUID() };
    const requestId = retry.current.id;
    if (session.id) {
      if (input instanceof File) throw { error: "work-file" };
      await session.stage({ type: "evidence", data: input }, requestId);
      retry.current = undefined;
      return requestId;
    }
    const data =
      input instanceof File
        ? { requestId, upload: await toUpload(input) }
        : { requestId, revision: state.history.length, action: input };
    const value = await send({ scope, data }).unwrap();
    dispatch(api.util.upsertQueryEntries([{ endpointName: "evidence", arg: scope, value }]));
    retry.current = undefined;
    return requestId;
  };
  async function run(items: (File | EvidenceAction)[]) {
    if (workingRef.current || !items.length) return;
    workingRef.current = true;
    working(true);
    fail("");
    const errors: string[] = [];
    let last;
    try {
      for (const input of items) {
        try {
          if (input instanceof File && input.size > 5 * 1024 * 1024) {
            errors.push(input.name + " · Nejvýše 5 MB");
            continue;
          }
          last = await write(input);
        } catch (e) {
          errors.push((input instanceof File ? input.name + " · " : "") + errorText(e));
          if (e && typeof e === "object" && "status" in e && e.status === 409) conflict(true);
        }
      }
    } finally {
      workingRef.current = false;
      working(false);
      fail(errors.join(" · "));
    }
    return last;
  }
  const notice = (error || message) && (
    <Alert
      severity="error"
      onClose={() => fail("")}
      action={
        stale || error ? (
          <Button
            onClick={() => {
              fail("");
              conflict(false);
              if (session.id)
                void dispatch(
                  api.endpoints.workDetail.initiate(
                    { scope, id: session.id },
                    { forceRefetch: true, subscribe: false },
                  ),
                );
              else void refetch();
            }}
          >
            Načíst změny
          </Button>
        ) : undefined
      }
    >
      {message || errorText(error)}
    </Alert>
  );
  const documentPage = page === "inbox" && !!item && !!state;
  const surface = useRef<HTMLDivElement>(null);
  const listPosition = useRef(0);
  useLayoutEffect(() => {
    if (page !== "inbox" || !surface.current) return;
    surface.current.scrollTop = documentPage ? 0 : listPosition.current;
  }, [page, documentPage]);
  return (
    <>
      <Heading page={page} context={context} />
      <EvidenceSurface
        ref={surface}
        data-view={page}
        onScroll={
          page === "inbox" && !documentPage
            ? (event) => {
                listPosition.current = event.currentTarget.scrollTop;
              }
            : undefined
        }
      >
        {!documentPage && notice}
        {!state && !error && <LinearProgress />}
        {state &&
          children({
            ...context,
            state,
            item,
            notice,
            busy,
            readonly: workspace.role === "reader",
            save: (a) => run([a]),
            upload: async (files) => {
              await run(files);
            },
            fail,
          })}
      </EvidenceSurface>
    </>
  );
}
export function MasterDetail({
  title,
  tools,
  beforePanes,
  list,
  children,
  back,
}: {
  title: string;
  tools?: ReactNode;
  beforePanes?: ReactNode;
  list: ReactNode;
  children?: ReactNode;
  back: string;
}) {
  return (
    <>
      <div className="bar">
        <PageTitle>{title}</PageTitle>
        {tools}
      </div>
      {beforePanes}
      <div className={"panes" + (children ? " selected" : "")}>
        <Paper variant="outlined" className="list">
          {list}
        </Paper>
        {children && (
          <Paper variant="outlined" className="detail">
            <Button className="back" startIcon={<Back />} component={Link} to={back}>
              Zpět na seznam
            </Button>
            {children}
          </Paper>
        )}
      </div>
    </>
  );
}
export function EventLines({ event }: { event: Activity }) {
  return (
    <div className="lines">
      {event.lines.map((l, i) => (
        <div className="row" key={i}>
          <strong>{l.description}</strong>
          <span>
            {l.quantity} × {money(czk(minor(l.unitNet)))}
          </span>
        </div>
      ))}
    </div>
  );
}
export function Generated({ event, doc }: { event: Activity; doc: EvidenceDocument }) {
  return (
    <div className="sheet">
      <GlobalStyles
        styles={{
          "@media print": {
            "body *": { visibility: "hidden" },
            ".sheet,.sheet *": { visibility: "visible" },
            ".sheet": { position: "absolute", inset: "0 0 auto", background: "white !important" },
            ".sheet .row": { breakInside: "avoid" },
          },
        }}
      />
      <h2>
        {labels[doc.data.kind]} {doc.data.number}
      </h2>
      <p>
        {doc.data.date && date(doc.data.date)} · {eventLabel(event)}
      </p>
      <div className="row">
        <span>Dodavatel · {event.seller}</span>
        <span>Odběratel · {event.buyer}</span>
      </div>
      <EventLines event={event} />
      <small>Ceny v Kč bez DPH</small>
    </div>
  );
}
export const EvidenceSurface = styled("div")({
  display: "flex",
  flexDirection: "column",
  gap: 18,
  minHeight: 0,
  flex: 1,
  padding: "24px 30px",
  overflowY: "auto",
  fontSize: 14,
  "& .bar,& .row,& .inline": { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" },
  "& .bar h1,& .row > :first-child": { marginRight: "auto" },
  "& .panes": { display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: 18, alignItems: "start" },
  "&[data-view=orders] .panes": { maxWidth: 1400 },
  "& .panes.selected": { gridTemplateColumns: "minmax(290px, .75fr) minmax(0,1.4fr)" },
  "& .list, & .detail": { minWidth: 0, borderRadius: 14, overflow: "hidden" },
  "& .detail,& .stack": { display: "flex", flexDirection: "column", gap: 18 },
  "& .detail": { padding: 24, overflowWrap: "anywhere" },
  "& .back": { display: "none" },
  "& h2, & h3, & p": { margin: 0 },
  "& h2": { fontSize: 19, letterSpacing: "-.3px" },
  "& h3": { fontSize: 15 },
  "& small, & p": { fontSize: 13, color: theme.palette.text.secondary },
  "& .filters": { padding: "16px 16px 12px", display: "grid", gap: 12 },
  "& .choices": { display: "flex", flexWrap: "wrap", gap: 4, background: "#f2f4fa", borderRadius: 9, padding: 4 },
  "& .choices .MuiButton-root": { flex: "1 0 auto", minWidth: 0, fontSize: 12, padding: "5px 2px", color: "#5e6881" },
  "& .choices .MuiButton-root[aria-pressed=true]": {
    background: "white",
    color: "#4e45d4",
    boxShadow: "0 1px 5px #242b5014",
  },
  "& .entry": {
    padding: "15px 18px",
    display: "flex",
    gap: 12,
    alignItems: "center",
    borderTop: border,
    color: "inherit",
    textDecoration: "none",
  },
  "& .entry:hover": { textDecoration: "none", background: "#fafaff" },
  "& .entry[aria-current=page]": { background: "#f4f3ff", boxShadow: "inset 3px 0 #6156e8" },
  "& .entry div": { minWidth: 0, flex: 1 },
  "& .entry strong,& .entry small": {
    display: "block",
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
  },
  "& .entry small": { marginTop: 4, fontSize: 12 },
  "& .icon": {
    display: "grid",
    placeItems: "center",
    width: 37,
    height: 39,
    background: "#eeedff",
    color: "#5548db",
    borderRadius: 10,
    flexShrink: 0,
  },
  "& .grid": { display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 16 },
  "& .grid .wide": { gridColumn: "1/-1" },
  "&[data-view=orders] section": { borderTop: border, paddingTop: 16 },
  "& .lines .row": { padding: "10px 0", borderBottom: border },
  "& .lines": { minWidth: 0 },
  "& .empty": { padding: "36px 20px", textAlign: "center" },
  "& .sheet,& .tint": { background: "#f7f8fc", padding: 16, borderRadius: 10, display: "grid", gap: 12 },
  "& a:not(.MuiButtonBase-root):not(.entry)": { color: "#4b42c9", textDecoration: "none" },
  "& fieldset.body": { margin: 0, border: 0, padding: 0, minWidth: 0 },
  "& .MuiButton-root": { fontSize: 13 },
  "@media(max-width:1130px)": {
    padding: 16,
    "& .detail": { padding: 18 },
    "& .panes.selected": { gridTemplateColumns: "minmax(260px,.75fr) minmax(0,1.5fr)" },
  },
  "@media(max-width:980px)": {
    "& .panes.selected": { gridTemplateColumns: "minmax(0,1fr)" },
    "& .selected .list": { display: "none" },
    "& .back": { display: "inline-flex", alignSelf: "start" },
  },
  "@media(max-width:600px)": {
    padding: 12,
    gap: 12,
    "& .grid": { gridTemplateColumns: "minmax(0,1fr)" },
    "& .detail": { padding: 15 },
  },
});
