import { WorkSession, WorkBanner, useWork } from "./WorkSession.js";
import TaskIcon from "@mui/icons-material/FactCheckOutlined";
import BotIcon from "@mui/icons-material/SmartToyOutlined";
import InboxIcon from "@mui/icons-material/MoveToInboxOutlined";
import OrdersIcon from "@mui/icons-material/AssignmentOutlined";
import { memo, useEffect, useMemo, useState, type ReactElement } from "react";
import {
  Alert,
  Avatar,
  Button,
  ButtonBase,
  Drawer,
  IconButton,
  LinearProgress,
  ListItemIcon,
  MenuItem,
  Tooltip,
  useMediaQuery,
} from "@mui/material";
import OverviewIcon from "@mui/icons-material/SpaceDashboardOutlined";
import CollapseIcon from "@mui/icons-material/KeyboardDoubleArrowLeftRounded";
import { Dashboard } from "./Dashboard.js";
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
import { Link, NavLink, Navigate, Outlet, useLocation, useMatch, useOutletContext, useParams } from "react-router";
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
  UserActions,
  SettingsLinks,
  SettingsBody,
  SettingsPane,
  SettingsBar,
  settingsDrawer,
} from "./Workspace.styles.js";
import { PageMain, PageHeading, PageTitle, Content } from "./layout.js";
import { SettingsContent, SetupPanel } from "./Setup.styles.js";

const icons = { bank: Bank, journal: Journal, people: Contacts };
const prague = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Prague" });
const year = profile.from.slice(0, 4);
export type Context = {
  scope: Scope;
  root: string;
  workspace: Workspace;
  today: string;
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
  return (
    <WorkSession key={username} scope={scope} workspace={data}>
      {(ws) => <BookShell scope={scope} workspace={ws} />}
    </WorkSession>
  );
});

function BookShell({ scope, workspace }: { scope: Scope; workspace: Workspace }) {
  const { session } = useIdentity();
  const mobile = useMediaQuery("(max-width: 860px)");
  const [tool, open] = useState<"switch" | "calc" | "menu" | null>(null);
  const root = subjectRoot(scope.company);
  useEffect(() => rememberSubject(scope.company), [scope.company]);
  const today = prague.format(new Date());
  const context = useMemo(() => ({ scope, root, workspace, today }), [scope, root, workspace, today]);
  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      if (tool || document.querySelector('[role="dialog"], [role="menu"]')) return;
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
      mobile={mobile}
      name={workspace.book.company.name}
      open={open}
      owner={workspace.role === "owner"}
      internal={periodsOf(workspace.book.company)[0].regime !== "accounting"}
    />
  );
  return (
    <WorkspaceLayout>
      <WorkspaceHeader>
        {mobile && (
          <>
            <IconButton aria-label="Menu" onClick={() => open("menu")}>
              <Menu />
            </IconButton>
            <WorkspaceBrand root={root} />
          </>
        )}
        <UserMenu />
      </WorkspaceHeader>
      {mobile ? (
        <Drawer open={tool === "menu"} onClose={() => open(null)}>
          {side}
        </Drawer>
      ) : (
        side
      )}
      <PageMain>
        <WorkBanner root={root} />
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

function WorkspaceBrand({ root, collapsed = false }: { root: string; collapsed?: boolean }) {
  return (
    <Link to={root} className="brand" data-action="home" title={collapsed ? "Open Accounting" : undefined}>
      <img src="/favicon.svg" width="32" height="32" alt="" />
      <span className="sidebar-label">Open Accounting</span>
    </Link>
  );
}

const sidebarPreference = "open-accounting-sidebar-collapsed";

function readSidebarPreference() {
  try {
    return localStorage.getItem(sidebarPreference) === "true";
  } catch {
    return false;
  }
}

function SidebarHint({ title, children }: { title: string | false; children: ReactElement }) {
  return (
    <Tooltip
      title={title}
      placement="right"
      disableHoverListener={!title}
      disableFocusListener={!title}
      disableTouchListener={!title}
    >
      {children}
    </Tooltip>
  );
}

function SidebarLink({
  to,
  section,
  page,
  label,
  icon: Icon,
  collapsed,
  close,
}: {
  to: string;
  section?: string;
  page: string;
  label: string;
  icon: typeof OverviewIcon;
  collapsed: boolean;
  close: () => void;
}) {
  const active = useMatch({ path: section ?? to, end: page === "overview" });
  return (
    <SidebarHint title={collapsed && label}>
      <Button
        component={Link}
        to={to}
        aria-current={active ? (section ? "location" : "page") : undefined}
        data-page={page}
        startIcon={<Icon />}
        onClick={close}
      >
        <span className="sidebar-label">{label}</span>
      </Button>
    </SidebarHint>
  );
}

const Sidebar = memo(function Sidebar({
  root,
  mobile,
  internal,
  owner,
  name,
  open,
}: {
  root: string;
  mobile: boolean;
  internal: boolean;
  owner: boolean;
  name: string;
  open: (tool: "calc" | "switch" | null) => void;
}) {
  const [collapsed, setCollapsed] = useState(() => !mobile && readSidebarPreference());
  const toggleLabel = collapsed ? "Rozbalit panel" : "Sbalit panel";
  function toggle() {
    setCollapsed(!collapsed);
    try {
      localStorage.setItem(sidebarPreference, String(!collapsed));
    } catch {
      // Keep the toggle usable when browser storage is disabled.
    }
  }
  const link = { collapsed, close: () => open(null) };
  return (
    <SidePanel data-collapsed={collapsed} data-mobile={mobile}>
      {!mobile && <WorkspaceBrand root={root} collapsed={collapsed} />}
      <nav id="workspace-navigation">
        <SidebarLink {...link} page="overview" to={root} icon={OverviewIcon} label="Přehled" />
        <SidebarLink {...link} page="task" to={root + "/task"} icon={TaskIcon} label="Úkoly" />
        <h2><span className="sidebar-label">Agendy</span></h2>
        <SidebarLink {...link} page="inbox" to={root + "/inbox"} icon={InboxIcon} label="Podklady" />
        <SidebarLink {...link} page="orders" to={root + "/orders"} icon={OrdersIcon} label="Objednávky" />
        <SidebarLink
          {...link}
          page="documents"
          to={agendaPath(root, "invoice")}
          section={root + "/invoices"}
          icon={Receipt}
          label="Doklady"
        />
        {(Object.keys(icons) as (keyof typeof icons)[]).map((page) => (
          <SidebarLink
            {...link}
            key={page}
            page={page}
            to={agendaPath(root, page)}
            icon={icons[page]}
            label={page === "journal" && internal ? "Interní deník" : pages[page]}
          />
        ))}
        {owner && (
          <SidebarLink
            {...link}
            page="settings"
            to={root + "/settings/documents"}
            section={root + "/settings"}
            icon={Settings}
            label="Nastavení"
          />
        )}
        <h2><span className="sidebar-label">Nástroje</span></h2>
        <SidebarHint title={collapsed && "Kalkulačka DPH (F11)"}>
          <Button data-action="calc" startIcon={<Calculator />} onClick={() => open("calc")}>
            <span className="sidebar-label">Kalkulačka DPH</span>
            <kbd className="sidebar-label">F11</kbd>
          </Button>
        </SidebarHint>
        <SidebarLink {...link} page="law" to="/laws" icon={Rules} label="Katalog předpisů" />
        <SidebarHint title={collapsed && "Zabezpečení účtu"}>
          <Button component={Link} to="/security" state={{ from: root }} data-action="security" startIcon={<Members />}>
            <span className="sidebar-label">Zabezpečení účtu</span>
          </Button>
        </SidebarHint>
      </nav>
      <Tooltip
        title={collapsed ? `${name} · ${year} · CZK · Změnit firmu (Ctrl+U)` : "Změnit firmu (Ctrl+U)"}
        describeChild={!collapsed}
        placement="right"
      >
        <ButtonBase className="company" data-action="switch" onClick={() => open("switch")}>
          <Business />
          <span className="sidebar-label">
            {name}
            <small>{year} · CZK</small>
          </span>
          <Switch className="sidebar-label" fontSize="small" />
        </ButtonBase>
      </Tooltip>
      {!mobile && (
        <ButtonBase
          className="sidebar-toggle"
          data-action="toggle-sidebar"
          aria-expanded={!collapsed}
          aria-controls="workspace-navigation"
          aria-label={toggleLabel}
          title={collapsed ? toggleLabel : undefined}
          onClick={toggle}
          disableRipple
        >
          <CollapseIcon />
          <span className="sidebar-label">Sbalit panel</span>
        </ButtonBase>
      )}
    </SidePanel>
  );
});

const UserMenu = memo(function UserMenu() {
  const { session } = useIdentity();
  const signOut = useSignOut();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  if (!session) return null;
  const { profile: person, username } = session;
  const displayName = person ? person.firstName + " " + person.lastName : username;
  const initials = person ? person.firstName[0] + person.lastName[0] : username.slice(0, 2);
  const close = () => setAnchor(null);
  return (
    <>
      <IconButton
        id="user-menu-button"
        data-action="user-menu"
        aria-label={`Uživatelská nabídka (${displayName})`}
        title={person ? `${displayName} (${username})` : username}
        aria-haspopup="menu"
        aria-controls={anchor ? "user-menu" : undefined}
        aria-expanded={Boolean(anchor)}
        onClick={(event) => setAnchor(event.currentTarget)}
      >
        <Avatar>{initials.toUpperCase()}</Avatar>
      </IconButton>
      <UserActions
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={close}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{ list: { id: "user-menu", "aria-labelledby": "user-menu-button" } }}
      >
        <MenuItem
          data-action="logout"
          onClick={() => {
            close();
            void signOut();
          }}
        >
          <ListItemIcon>
            <Logout fontSize="small" />
          </ListItemIcon>
          Odhlásit se
        </MenuItem>
      </UserActions>
    </>
  );
});

export const Heading = memo(function Heading({
  page,
  context,
}: {
  page: Page | "overview" | "settings" | "inbox" | "orders" | "task";
  context: Context;
}) {
  const { book } = context.workspace;
  const dispatch = useAppDispatch();
  const documents = page === "invoice" || page === "purchase" || isAdvance(page);
  const label =
    page === "task"
      ? "Úkoly"
      : page === "inbox"
        ? "Podklady"
        : page === "orders"
          ? "Objednávky"
          : page === "settings"
            ? "Nastavení"
            : page === "overview"
              ? "Přehled"
              : page === "journal" && periodsOf(book.company)[0].regime !== "accounting"
                ? "Interní deník"
                : documents
                  ? "Doklady"
                  : pages[page];
  useEffect(() => {
    document.title = label + " · Open Accounting";
  }, [label]);
  if (documents || page === "settings" || page === "inbox" || page === "orders" || page === "task") return null;
  return (
    <PageHeading className="heading" data-view={page}>
      <PageTitle>{label}</PageTitle>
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
      { path: "agents", label: "Agenti", icon: BotIcon },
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
  const session = useWork();
  if (session.id) return <Navigate to={root + "/task/changes/" + session.id} replace />;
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
  const { search } = useLocation();
  const selected = documentId(page, record);
  const write = role !== "reader";
  const list = agendaPath(root, page);
  const close = useCloseOverlay(selected ? documentPath(root, "invoice", selected) : list);
  const rows = useMemo(() => (page === "invoice" ? receivables.run(book, today) : []), [page, book, today]);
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
      <Navigate to={root + "/settings/registration"} replace state={{ beforeIssue: true, register: page, search }} />
    ) : (
      <Missing to={root} message="Před vystavením faktury musí správce doplnit údaje o zápisu" />
    );
  if (form === "pay" && (!current || current.status === "paid"))
    return <Missing to={list} message="Fakturu nelze uhradit." />;
  if (form && form !== "pay" && (page === "invoice" || page === "purchase" || isAdvance(page)))
    return (
      <>
        <Heading context={context} page={page} />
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
