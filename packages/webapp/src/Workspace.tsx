import { WorkSession, WorkBanner, useWork } from "./WorkSession.js";
import TaskIcon from "@mui/icons-material/FactCheckOutlined";
import InboxIcon from "@mui/icons-material/MoveToInboxOutlined";
import OrdersIcon from "@mui/icons-material/AssignmentOutlined";
import { memo, useEffect, useMemo, useState, type ReactElement, type ReactNode } from "react";
import {
  Alert,
  Avatar,
  Button,
  ButtonBase,
  Divider,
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
import Accounts from "@mui/icons-material/AccountBalanceOutlined";
import Switch from "@mui/icons-material/UnfoldMore";
import Receipt from "@mui/icons-material/DescriptionOutlined";
import DeclarationIcon from "@mui/icons-material/MenuBookOutlined";
import Contacts from "@mui/icons-material/PeopleOutline";
import JournalIcon from "@mui/icons-material/LibraryBooksOutlined";
import SecurityIcon from "@mui/icons-material/KeyOutlined";
import { DocumentEditor } from "./DocumentEditor.js";
import { DocumentAction, Documents } from "./Documents.js";
import { Contacts as AddressBook } from "./Contacts.js";
import { Journal } from "./Journal.js";
import Settings from "@mui/icons-material/SettingsOutlined";
import Numbers from "@mui/icons-material/Numbers";
import ChartOfAccountsIcon from "@mui/icons-material/FormatListNumberedOutlined";
import Posting from "@mui/icons-material/AccountTreeOutlined";
import Palette from "@mui/icons-material/PaletteOutlined";
import Percent from "@mui/icons-material/Percent";

import { isAdvance, ordersEnabled, type AdvancePage } from "./paths.js";
import Menu from "@mui/icons-material/Menu";
import Logout from "@mui/icons-material/Logout";
import { Link, NavLink, Navigate, Outlet, useLocation, useMatch, useOutletContext, useParams } from "react-router";
import type { Workspace } from "@open-accounting/cloud";
import { needsDeclaration, periodAt, receivables, type Declaration } from "@open-accounting/ontology";
import { RegimeForm } from "./RegimeForm.js";
import { Missing, useIdentity, useSignOut } from "./App.js";
import { api, useAppDispatch, type Scope } from "./state.js";
import { agendaPath, documentId, documentPath, pages, rememberSubject, subjectRoot, type Page } from "./paths.js";
import { useAbsoluteNavigate, useCloseOverlay } from "./navigation.js";
import { Dialogs } from "./Dialogs.js";
import { errorText } from "./messages.js";
import {
  WorkspaceLayout,
  SidePanel,
  WorkspaceHeader,
  UserActions,
  SettingsLinks,
  SettingsPane,
  workspaceDrawer,
} from "./Workspace.styles.js";
import { PageMain, PageHeading, PageTitle, Content } from "./layout.js";
import { SettingsContent, SetupPanel } from "./Setup.styles.js";

const prague = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Prague" });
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
  const mobile = useMediaQuery(workspaceDrawer);
  const [tool, open] = useState<"switch" | "calc" | "menu" | null>(null);
  const root = subjectRoot(scope.company);
  useEffect(() => rememberSubject(scope.company), [scope.company]);
  const today = prague.format(new Date());
  const context = useMemo(() => ({ scope, root, workspace, today }), [scope, root, workspace, today]);
  useEffect(() => {
    if (!mobile && tool === "menu") open(null);
  }, [mobile, tool]);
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
      declaration={needsDeclaration(workspace.book.company)}
    />
  );
  return (
    <WorkspaceLayout>
      <WorkspaceHeader>
        {mobile && (
          <>
            <IconButton
              aria-label="Menu"
              aria-expanded={tool === "menu"}
              aria-controls={tool === "menu" ? "workspace-drawer" : undefined}
              onClick={() => open("menu")}
            >
              <Menu />
            </IconButton>
            <WorkspaceBrand root={root} />
          </>
        )}
        <UserMenu root={root} />
      </WorkspaceHeader>
      {mobile ? (
        <Drawer
          open={tool === "menu"}
          onClose={() => open(null)}
          slotProps={{ paper: { id: "workspace-drawer", sx: { flexDirection: "row", maxWidth: "calc(100vw - 32px)" } } }}
        >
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
          date={today}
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
  owner,
  declaration,
  name,
  open,
}: {
  root: string;
  mobile: boolean;
  owner: boolean;
  declaration: boolean;
  name: string;
  open: (tool: "switch" | null) => void;
}) {
  const [collapsed, setCollapsed] = useState(() => !mobile && readSidebarPreference());
  const inSettings = useMatch("/subjects/:subjectId/settings/*");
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
  const settings = owner && inSettings && <SettingsNavigation {...link} root={root} declaration={declaration} />;
  return (
    <>
      <SidePanel id="workspace-menu" data-collapsed={collapsed} data-mobile={mobile}>
        {!mobile && <WorkspaceBrand root={root} collapsed={collapsed} />}
        <nav className="sidebar-navigation" id="workspace-navigation" aria-label="Hlavní navigace">
          <SidebarLink {...link} page="overview" to={root} icon={OverviewIcon} label="Přehled" />
          <SidebarLink {...link} page="task" to={root + "/task"} icon={TaskIcon} label="Úkoly" />
          <SidebarLink {...link} page="inbox" to={root + "/inbox"} icon={InboxIcon} label="Podklady" />
          {ordersEnabled && (
            <SidebarLink {...link} page="orders" to={root + "/orders"} icon={OrdersIcon} label="Objednávky" />
          )}
          <SidebarLink
            {...link}
            page="documents"
            to={agendaPath(root, "invoice")}
            section={root + "/invoices"}
            icon={Receipt}
            label={titles.documents}
          />
          <SidebarLink {...link} page="people" to={agendaPath(root, "people")} icon={Contacts} label={pages.people} />
          <SidebarLink {...link} page="journal" to={agendaPath(root, "journal")} icon={JournalIcon} label={pages.journal} />
          {owner && (
            <SidebarLink
              {...link}
              page="settings"
              to={root + "/settings/number-series"}
              section={root + "/settings"}
              icon={Settings}
              label="Nastavení"
            />
          )}
        </nav>
        <Tooltip
          title={collapsed ? `${name} · CZK · Změnit firmu (Ctrl+U)` : "Změnit firmu (Ctrl+U)"}
          describeChild={!collapsed}
          placement="right"
        >
          <ButtonBase className="company" data-action="switch" onClick={() => open("switch")}>
            <Business />
            <span className="sidebar-label">
              {name}
              <small>CZK</small>
            </span>
            <Switch className="sidebar-label" fontSize="small" />
          </ButtonBase>
        </Tooltip>
        {!mobile && (
          <ButtonBase
            className="sidebar-toggle"
            data-action="toggle-sidebar"
            aria-expanded={!collapsed}
            aria-controls={settings ? "workspace-navigation settings-navigation" : "workspace-navigation"}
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
      {settings}
    </>
  );
});

const UserMenu = memo(function UserMenu({ root }: { root: string }) {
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
        <MenuItem component={Link} to="/security" state={{ from: root }} data-action="security" onClick={close}>
          <ListItemIcon>
            <SecurityIcon fontSize="small" />
          </ListItemIcon>
          Zabezpečení
        </MenuItem>
        <Divider component="li" />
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

const titles = {
  overview: "Přehled",
  task: "Úkoly",
  inbox: "Podklady",
  documents: "Faktury",
  orders: "Objednávky",
  people: pages.people,
  journal: pages.journal,
  settings: "Nastavení",
};

export const Heading = memo(function Heading({ page, children }: {
  page: Page | keyof typeof titles;
  children?: ReactNode;
}) {
  const label = page === "invoice" || page === "purchase" || isAdvance(page) ? titles.documents : titles[page];
  useEffect(() => {
    document.title = label + " · Open Accounting";
  }, [label]);
  if (page !== "overview" && page !== "people" && page !== "documents" && page !== "journal") return null;
  return (
    <PageHeading className="heading" data-view={page}>
      <PageTitle>{label}</PageTitle>
      {children}
    </PageHeading>
  );
});

export function Overview() {
  const context = useOutletContext<Context>();
  return (
    <>
      <Heading page="overview" />
      <Dashboard root={context.root} workspace={context.workspace} today={context.today} />
    </>
  );
}

const settingsLinks = [
  { path: "number-series", label: "Číselné řady", icon: Numbers },
  { path: "chart-of-accounts", label: "Účtový rozvrh", icon: ChartOfAccountsIcon },
  { path: "posting-presets", label: "Předkontace", icon: Posting },
  { path: "bank-accounts", label: "Bankovní účty", icon: Accounts },
  { path: "registration", label: "Údaje o zápisu", icon: Business },
  { path: "vat", label: "Vztah k DPH", icon: Percent },
  { path: "documents/appearance", label: "Šablony dokumentů", icon: Palette },
  { path: "", label: "Doplnit evidenci", icon: DeclarationIcon },
];

function SettingsNavigation({ root, declaration, collapsed, close }: {
  root: string;
  declaration: boolean;
  collapsed: boolean;
  close: () => void;
}) {
  return (
    <SettingsLinks id="settings-navigation" aria-label="Nastavení" data-collapsed={collapsed}>
      {settingsLinks.map(({ path, label, icon: Icon }) =>
        path || declaration ? (
          <SidebarHint key={path} title={collapsed && label}>
            <Button
              component={NavLink}
              to={root + "/settings" + (path ? "/" + path : "")}
              end={path !== "registration"}
              startIcon={<Icon />}
              data-action={path === "documents/appearance" ? "appearance" : undefined}
              onClick={close}
            >
              <span className="sidebar-label">{label}</span>
            </Button>
          </SidebarHint>
        ) : null,
      )}
    </SettingsLinks>
  );
}

export function SettingsLayout() {
  const context = useOutletContext<Context>();
  const {
    root,
    workspace: { role },
  } = context;
  const session = useWork();
  if (session.id) return <Navigate to={root + "/task/changes/" + session.id} replace />;
  if (role !== "owner") return <Navigate to={root} replace />;
  return (
    <>
      <Heading page="settings" />
      <SettingsPane data-view="settings">
        <Outlet context={context} />
      </SettingsPane>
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
  if (!needsDeclaration(book.company)) return <Navigate to={root + "/settings/number-series"} replace />;
  function save(declaration: Declaration) {
    void declare({ scope, data: declaration }).then(({ data }) => {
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

type AgendaProps = { page: Page; tab?: number; form?: "issue" | "receive" | "edit" | "pay" | AdvancePage };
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
  const records = isAdvance(page) ? book.advances : page === "purchase" ? book.purchases : undefined;
  const missing = selected && !current && !records?.some((row) => row.id === selected);
  if (missing) return <Missing to={list} message="Faktura nebyla nalezena." />;
  if (form && !write) return <Missing to={list} message="Máte přístup pouze pro čtení." />;
  if ((form === "issue" || form === "issuedAdvance") && !book.company.registry)
    return role === "owner" ? (
      <Navigate to={root + "/settings/registration/complete"} replace state={{ beforeIssue: true, register: page, search }} />
    ) : (
      <Missing to={root} message="Před vystavením faktury musí správce doplnit údaje o zápisu" />
    );
  if (form === "pay" && (!current || current.status === "paid"))
    return <Missing to={list} message="Fakturu nelze uhradit." />;
  if (form && form !== "pay" && (page === "invoice" || page === "purchase" || isAdvance(page)))
    return (
      <>
        <Heading page={page} />
        <DocumentEditor page={page} editingId={form === "edit" ? selected : undefined} />
      </>
    );
  if (page === "people") return <AddressBook />;
  if (page === "journal")
    return (
      <>
        <Heading page="journal">
          {periodAt(book.company, today).regime !== "accounting" && <small>Interní přehled</small>}
        </Heading>
        <Content>
          <Journal book={book} root={root} />
        </Content>
      </>
    );
  return (
    <>
      <Heading page="documents">{write && <DocumentAction root={root} page={page} />}</Heading>
      <Content>
        <Documents page={page} selected={selected} tab={tab} current={current} receivables={rows} />
      </Content>
      {form === "pay" && (
        <Dialogs
          key={form + selected}
          session={session}
          mode={form}
          close={close}
          current={current}
          scope={scope}
          date={today}
        />
      )}
    </>
  );
}
