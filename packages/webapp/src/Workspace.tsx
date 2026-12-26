import { memo, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Avatar,
  Button,
  ButtonBase,
  Drawer,
  IconButton,
  LinearProgress,
  Typography,
  useMediaQuery,
} from "@mui/material";
import OverviewIcon from "@mui/icons-material/SpaceDashboardOutlined";
import { Dashboard } from "./Dashboard.js";
import Add from "@mui/icons-material/Add";
import Business from "@mui/icons-material/BusinessOutlined";
import Switch from "@mui/icons-material/UnfoldMore";
import Receipt from "@mui/icons-material/DescriptionOutlined";
import Bank from "@mui/icons-material/AccountBalanceOutlined";
import Journal from "@mui/icons-material/MenuBookOutlined";
import Contacts from "@mui/icons-material/PeopleOutline";
import Rules from "@mui/icons-material/GavelOutlined";
import Calculator from "@mui/icons-material/CalculateOutlined";
import Members from "@mui/icons-material/KeyOutlined";
import { DocumentEditor } from "./DocumentEditor.js";
import { Documents } from "./Documents.js";
import { Contacts as AddressBook } from "./Contacts.js";
import Settings from "@mui/icons-material/SettingsOutlined";
import Numbers from "@mui/icons-material/Numbers";
import Palette from "@mui/icons-material/PaletteOutlined";
import Percent from "@mui/icons-material/Percent";
import ShowSections from "@mui/icons-material/ViewSidebarOutlined";
import Close from "@mui/icons-material/Close";

import { isAdvance, type AdvancePage } from "./paths.js";
import Menu from "@mui/icons-material/Menu";
import Logout from "@mui/icons-material/Logout";
import Check from "@mui/icons-material/FactCheckOutlined";
import { Link, NavLink, Navigate, Outlet, useMatch, useOutletContext, useParams } from "react-router";
import type { Workspace } from "@open-accounting/cloud";
import {
  needsDeclaration,
  periodsOf,
  profile,
  receivables,
  verifyBook,
  type NewCompany,
} from "@open-accounting/ontology";
import { RegimeForm } from "./RegimeForm.js";
import { Missing, useIdentity, useSignOut } from "./App.js";
import { actions, api, useAppDispatch, type Scope } from "./state.js";
import { agendaPath, documentId, documentPath, pages, rememberSubject, subjectRoot, type Page } from "./paths.js";
import { useAbsoluteNavigate, useCloseOverlay } from "./navigation.js";
import { Agendas } from "./Agendas.js";
import { Dialogs } from "./Dialogs.js";
import { errorText } from "./messages.js";
import {
  WorkspaceLayout,
  SidePanel,
  WorkspaceHeader,
  SettingsLinks,
  SettingsBody,
  SettingsPane,
  SettingsBar,
  settingsDrawer,
} from "./Workspace.styles.js";
import { PageMain, PageHeading, Content } from "./layout.js";
import { SettingsContent, SetupPanel } from "./Setup.styles.js";

const icons = { bank: Bank, journal: Journal, people: Contacts };
const prague = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Prague" });
const year = profile.from.slice(0, 4);
export type Context = {
  scope: Scope;
  root: string;
  workspace: Workspace;
  today: string;
  open: (action: "switch" | "calc" | "menu") => void;
};

export function Subject() {
  const { subjectId } = useParams();
  // The new membership is in the cache before React propagates the updated session context.
  const { username } = api.endpoints.session.useQueryState(undefined, {
    selectFromResult: ({ currentData }) => ({
      username: currentData?.companies.some((c) => c.id === subjectId) ? currentData.username : undefined,
    }),
  });
  if (!username || !subjectId) return <Missing message="Subjekt není dostupný." />;
  return <WorkspaceQuery key={subjectId} username={username} company={subjectId} />;
}

// Route changes within the same subject must not re-subscribe the workspace or rebuild the shell.
const WorkspaceQuery = memo(function WorkspaceQuery({ username, company }: Scope) {
  const scope = useMemo(() => ({ username, company }), [username, company]);
  const { data, error, refetch } = api.useWorkspaceQuery(scope, {
    refetchOnFocus: true,
    selectFromResult: ({ currentData, error }) => ({ data: currentData, error }),
  });
  const dispatch = useAppDispatch();
  const denied = error && "status" in error && (error.status === 401 || error.status === 403);
  useEffect(() => {
    if (denied) dispatch(api.util.invalidateTags(["Session"]));
  }, [denied, dispatch]);
  if (denied) return <Missing message={errorText(error)} />;
  if (error)
    return (
      <Alert severity="error" action={<Button onClick={refetch}>Obnovit</Button>}>
        {errorText(error)}
      </Alert>
    );
  if (!data) return <LinearProgress />;
  return <BookShell scope={scope} workspace={data} />;
});

function BookShell({ scope, workspace }: { scope: Scope; workspace: Workspace }) {
  const { session } = useIdentity();
  const mobile = useMediaQuery("(max-width: 860px)");
  const [tool, open] = useState<"switch" | "calc" | "menu" | null>(null);
  const root = subjectRoot(scope.company);
  useEffect(() => rememberSubject(scope.company), [scope.company]);
  const today = prague.format(new Date());
  const context = useMemo(() => ({ scope, root, workspace, today, open }), [scope, root, workspace, today]);
  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      if (tool || document.querySelector('[role="dialog"]')) return;
      if ((ev.ctrlKey && ev.key.toLowerCase() === "u") || ev.key === "F11") {
        ev.preventDefault();
        open(ev.key === "F11" ? "calc" : "switch");
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [tool]);
  const side = (
    <Sidebar
      root={root}
      name={workspace.book.company.name}
      email={scope.username}
      open={open}
      owner={workspace.role === "owner"}
      internal={periodsOf(workspace.book.company)[0].regime !== "accounting"}
    />
  );
  return (
    <WorkspaceLayout>
      {mobile ? (
        <Drawer open={tool === "menu"} onClose={() => open(null)}>
          {side}
        </Drawer>
      ) : (
        side
      )}
      <PageMain>
        <Outlet context={context} />
      </PageMain>
      {(tool === "switch" || tool === "calc") && (
        <Dialogs
          mode={tool}
          scope={scope}
          session={session}
          date={today > profile.through ? profile.through : today < profile.from ? profile.from : today}
          close={() => open(null)}
        />
      )}
    </WorkspaceLayout>
  );
}

function DocumentsLink({ root, open }: { root: string; open: (action: null) => void }) {
  const invoices = useMatch("/subjects/:subjectId/invoices/*");
  const all = useMatch("/subjects/:subjectId/documents");
  return (
    <Button
      component={Link}
      to={agendaPath(root, "documents")}
      aria-current={invoices || all ? "location" : undefined}
      startIcon={<Receipt />}
      data-page="documents"
      onClick={() => open(null)}
    >
      Doklady
    </Button>
  );
}
function SettingsLink({ root, open }: { root: string; open: (action: null) => void }) {
  const active = useMatch("/subjects/:subjectId/settings/*");
  return (
    <Button
      component={Link}
      to={root + "/settings/documents"}
      aria-current={active ? "location" : undefined}
      data-page="settings"
      startIcon={<Settings />}
      onClick={() => open(null)}
    >
      Nastavení
    </Button>
  );
}
const Sidebar = memo(function Sidebar({
  root,
  internal,
  owner,
  name,
  email,
  open,
}: {
  root: string;
  internal: boolean;
  owner: boolean;
  name: string;
  email: string;
  open: (tool: "calc" | "switch" | null) => void;
}) {
  const signOut = useSignOut();
  const person = useIdentity().session?.profile;
  const displayName = person ? person.firstName + " " + person.lastName : email;
  return (
    <SidePanel>
      <ButtonBase component={Link} to={root} onClick={() => open(null)} className="brand" data-action="home">
        <img src="/favicon.svg" width="32" height="32" alt="" />
        Open Accounting
      </ButtonBase>
      <ButtonBase className="company" data-action="switch" onClick={() => open("switch")} title="Změnit firmu (Ctrl+U)">
        <Business />
        <span>
          {name}
          <small>{year} · CZK</small>
        </span>
        <Switch fontSize="small" />
      </ButtonBase>
      <nav>
        <Button
          component={NavLink}
          to={root}
          end
          data-page="overview"
          startIcon={<OverviewIcon />}
          onClick={() => open(null)}
        >
          Přehled
        </Button>
        <h2>Agendy</h2>
        <DocumentsLink root={root} open={open} />
        {(Object.keys(icons) as (keyof typeof icons)[]).map((page) => {
          const Icon = icons[page];
          return (
            <Button
              key={page}
              component={NavLink}
              to={agendaPath(root, page)}
              data-page={page}
              startIcon={<Icon />}
              onClick={() => open(null)}
            >
              {page === "journal" && internal ? "Interní deník" : pages[page]}
            </Button>
          );
        })}
        {owner && <SettingsLink root={root} open={open} />}
        <h2>Nástroje</h2>
        <Button data-action="calc" startIcon={<Calculator />} onClick={() => open("calc")}>
          Kalkulačka DPH<kbd>F11</kbd>
        </Button>
        <Button component={Link} to="/laws" startIcon={<Rules />} data-page="law">
          Katalog předpisů
        </Button>
        <Button component={Link} to="/security" state={{ from: root }} data-action="security" startIcon={<Members />}>
          Zabezpečení účtu
        </Button>
      </nav>
      <div className="user">
        <Avatar>{(person ? person.firstName[0] + person.lastName[0] : email.slice(0, 2)).toUpperCase()}</Avatar>
        <strong title={email}>{displayName}</strong>
        <IconButton data-action="logout" aria-label="Odhlásit se" color="inherit" onClick={signOut}>
          <Logout />
        </IconButton>
      </div>
    </SidePanel>
  );
});

const Heading = memo(function Heading({
  page,
  context,
  editor = false,
}: {
  editor?: boolean;
  page: Page | "overview" | "settings";
  context: Context;
}) {
  const {
    root,
    workspace: { book, role },
    open,
  } = context;
  const dispatch = useAppDispatch();
  const mobile = useMediaQuery("(max-width: 860px)");
  const label =
    page === "settings"
      ? "Nastavení"
      : page === "overview"
        ? "Přehled"
        : page === "journal" && periodsOf(book.company)[0].regime !== "accounting"
          ? "Interní deník"
          : page === "invoice" || page === "purchase" || isAdvance(page)
            ? "Doklady"
            : pages[page];
  useEffect(() => {
    document.title = label + " · Open Accounting";
  }, [label]);
  return (
    <>
      <WorkspaceHeader>
        {mobile && (
          <IconButton aria-label="Menu" onClick={() => open("menu")}>
            <Menu />
          </IconButton>
        )}
        <ButtonBase className="context" onClick={() => open("switch")}>
          {book.company.name}
        </ButtonBase>
        <span>/</span>
        {label}
        <small>{year} · CZK</small>
      </WorkspaceHeader>
      {!editor && page !== "settings" && (
        <PageHeading className="heading" data-view={page}>
          <Typography variant="h5" component="h1">
            {label}
          </Typography>
          {role !== "reader" &&
            (page === "invoice" || page === "documents" || page === "purchase" || isAdvance(page)) && (
              <>
                {(page === "documents" || page === "purchase") && (
                  <Button
                    data-action="receive"
                    variant={page === "documents" ? "outlined" : "contained"}
                    startIcon={<Add />}
                    component={Link}
                    to={agendaPath(root, "purchase") + "/new"}
                    state={{ overlay: true }}
                  >
                    Přijatý doklad
                  </Button>
                )}
                {(page === "invoice" || page === "documents") && (
                  <Button
                    data-action="issue"
                    variant="contained"
                    startIcon={<Add />}
                    component={Link}
                    to={agendaPath(root, "invoice") + "/new"}
                    state={{ overlay: true }}
                  >
                    Vydat fakturu
                  </Button>
                )}
                {isAdvance(page) && (
                  <Button
                    data-action="new-advance"
                    variant="contained"
                    startIcon={<Add />}
                    component={Link}
                    to={agendaPath(root, page) + "/new"}
                    state={{ overlay: true }}
                  >
                    Nová záloha
                  </Button>
                )}
              </>
            )}
          {page === "journal" && (
            <Button
              data-action="verify"
              startIcon={<Check />}
              variant="outlined"
              onClick={() => {
                try {
                  const n = verifyBook.run(book);
                  dispatch(
                    actions.notify(
                      `Kontrola v pořádku · Faktury ${n.invoices} · Přijaté ${n.purchases} · Úhrady ${n.receipts}`,
                    ),
                  );
                } catch {
                  dispatch(actions.notify("Kontrola selhala. Doklady neodpovídají výpočtům nebo vazbám v deníku."));
                }
              }}
            >
              Ověřit doklady
            </Button>
          )}
        </PageHeading>
      )}
    </>
  );
});

export function Overview() {
  const context = useOutletContext<Context>();
  return (
    <>
      <Heading page="overview" context={context} />
      <Dashboard root={context.root} workspace={context.workspace} today={context.today} />
    </>
  );
}

const settingsGroups = [
  {
    title: "Fakturace",
    links: [
      { path: "documents", label: "Číselné řady", icon: Numbers },
      { path: "documents/appearance", label: "Vzhled", icon: Palette },
    ],
  },
  {
    title: "Obecné",
    links: [
      { path: "registration", label: "Údaje o zápisu", icon: Business },
      { path: "vat", label: "Vztah k DPH", icon: Percent },
      { path: "", label: "Doplnit evidenci", icon: Journal },
    ],
  },
];

const SettingsNavigation = memo(function SettingsNavigation({ declaration }: { declaration: boolean }) {
  const narrow = useMediaQuery(settingsDrawer);
  const [shown, show] = useState(false);
  const current = useMatch("/subjects/:subjectId/settings/*")?.params["*"] ?? "";
  const links = (
    <SettingsLinks aria-label="Nastavení">
      {narrow && (
        <IconButton aria-label="Zavřít nabídku nastavení" onClick={() => show(false)}>
          <Close fontSize="small" />
        </IconButton>
      )}
      {settingsGroups.map(({ title, links }) => (
        <div key={title}>
          <h2>{title}</h2>
          {links.map(({ path, label, icon: Icon }) =>
            path || declaration ? (
              <Button
                component={NavLink}
                key={path}
                to={path || "."}
                end
                startIcon={<Icon />}
                data-action={path === "documents/appearance" ? "appearance" : undefined}
                onClick={() => show(false)}
              >
                {label}
              </Button>
            ) : null,
          )}
        </div>
      ))}
    </SettingsLinks>
  );
  if (!narrow) return links;
  const section = settingsGroups.flatMap((group) => group.links).find((link) => link.path === current);
  return (
    <SettingsBar>
      <Button
        startIcon={<ShowSections />}
        onClick={() => show(true)}
        aria-expanded={shown}
        aria-haspopup="dialog"
        data-action="settings-menu"
      >
        {section?.label ?? "Nastavení"}
      </Button>
      <Drawer open={shown} onClose={() => show(false)} slotProps={{ paper: { "aria-label": "Sekce nastavení" } }}>
        {links}
      </Drawer>
    </SettingsBar>
  );
});

export function SettingsLayout() {
  const context = useOutletContext<Context>();
  const {
    root,
    workspace: { book, role },
  } = context;
  if (role !== "owner") return <Navigate to={root} replace />;
  return (
    <>
      <Heading page="settings" context={context} />
      <SettingsBody data-view="settings">
        <SettingsNavigation declaration={needsDeclaration(book.company)} />
        <SettingsPane>
          <Outlet context={context} />
        </SettingsPane>
      </SettingsBody>
    </>
  );
}
export function DeclarationRoute() {
  const {
    root,
    scope,
    workspace: { book, role },
  } = useOutletContext<Context>();
  const [declare, { isLoading, error }] = api.useDeclareMutation();
  const dispatch = useAppDispatch();
  const navigate = useAbsoluteNavigate();
  if (role !== "owner") return <Navigate to={root} replace />;
  if (!needsDeclaration(book.company)) return <Navigate to={root + "/settings/documents"} replace />;
  function save(company: NewCompany) {
    const { regime, expenseMethod, flatTax } = company.periods[0];
    void declare({ scope, data: { regime, expenseMethod, flatTax } }).then(({ data }) => {
      if (!data) return;
      dispatch(api.util.upsertQueryEntries([{ endpointName: "workspace", arg: scope, value: data }]));
      void navigate(root, { replace: true });
    });
  }
  return (
    <SettingsContent className="setup">
      <SetupPanel variant="outlined" className="setup-panel setup-wrap">
        <RegimeForm
          company={book.company}
          mode="complete"
          busy={isLoading}
          save={save}
          back={() => void navigate(root)}
        />
        {error && <Alert severity="error">{errorText(error)}</Alert>}
      </SetupPanel>
    </SettingsContent>
  );
}

type AgendaProps = { page: Page; tab?: number; form?: "issue" | "receive" | "pay" | AdvancePage };
export function AgendaRoute({ page, tab = 0, form }: AgendaProps) {
  const context = useOutletContext<Context>();
  const {
    root,
    workspace: { book, role },
    today,
    scope,
  } = context;
  const { session } = useIdentity();
  const { record } = useParams();
  const selected = documentId(page, record);
  const write = role !== "reader";
  const list = agendaPath(root, page);
  const close = useCloseOverlay(selected ? documentPath(root, "invoice", selected) : list);
  const rows = useMemo(
    () => (page === "invoice" || page === "documents" ? receivables.run(book, today) : []),
    [page, book, today],
  );
  const current = selected ? rows.find((r) => r.invoice.id === selected) : undefined;
  const missing =
    selected &&
    !current &&
    !(isAdvance(page) ? book.advances : page === "purchase" ? book.purchases : book.receipts)?.some(
      (row) => row.id === selected,
    );
  if (missing) return <Missing to={list} message="Doklad nebyl nalezen." />;
  if (form && !write) return <Missing to={list} message="Máte přístup pouze pro čtení." />;
  if ((form === "issue" || form === "issuedAdvance") && !book.company.registry)
    return role === "owner" ? (
      <Navigate to={root + "/settings/registration"} replace state={{ beforeIssue: true, register: page }} />
    ) : (
      <Missing to={root} message="Před vystavením faktury musí správce doplnit údaje o zápisu" />
    );
  if (form === "pay" && (!current || current.status === "paid"))
    return <Missing to={list} message="Fakturu nelze uhradit." />;
  if (form && form !== "pay" && (page === "invoice" || page === "purchase" || isAdvance(page)))
    return (
      <>
        <Heading context={context} page={page} editor />
        <DocumentEditor page={page} />
      </>
    );
  return (
    <>
      <Heading page={page} context={context} />
      <Content>
        {page === "people" ? (
          <AddressBook />
        ) : page === "bank" || page === "journal" ? (
          <Agendas page={page} book={book} selected={selected} root={root} />
        ) : (
          <Documents page={page} selected={selected} tab={tab} current={current} receivables={rows} />
        )}
      </Content>
      {form === "pay" && (
        <Dialogs
          key={form + selected}
          session={session}
          mode={form}
          close={close}
          current={current}
          scope={scope}
          date={today < profile.from ? profile.from : today > profile.through ? profile.through : today}
        />
      )}
    </>
  );
}
