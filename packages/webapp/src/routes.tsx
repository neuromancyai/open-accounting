import { Navigate, useLocation, useParams, type RouteObject } from "react-router";
import { Account, App, Ready, Home, Missing, Protected, SetupPage } from "./App.js";
import { AgendaRoute, DeclarationRoute, SettingsLayout, Subject, Overview } from "./Workspace.js";
import { VatRoute } from "./VatRoute.js";
import { CompleteRegistration, RegistrationRoute } from "./RegistrationRoute.js";
import { invoiceTabs, ordersEnabled, segments, type Page } from "./paths.js";

// The former combined list also accepted links filtered to received-only document types.
function DocumentsRedirect() {
  const { search, hash } = useLocation();
  const type = new URLSearchParams(search).get("type");
  const path = type === "receipt" || type === "other" ? segments.purchase : segments.invoice;
  return <Navigate replace to={{ pathname: "../" + path, search, hash }} />;
}

const taskPage = async () => ({ Component: (await import("./TaskPage.js")).TaskPage });

function LegacyTaskRedirect() {
  const { taskId, changeId } = useParams();
  const { search, hash } = useLocation();
  const suffix = taskId
    ? "/" + encodeURIComponent(taskId)
    : changeId === "imports"
      ? "/imports"
      : changeId
        ? "/changes/" + encodeURIComponent(changeId)
        : "";
  return <Navigate replace to={{ pathname: "../task" + suffix, search, hash }} />;
}

function agendas(): RouteObject[] {
  return [
    { index: true, Component: Overview },
    { path: "task/:taskId?", lazy: taskPage },
    { path: "task/changes/:changeId", lazy: taskPage },
    { path: "work/tasks/:taskId", Component: LegacyTaskRedirect },
    { path: "work/:changeId?", Component: LegacyTaskRedirect },
    {
      path: "settings",
      Component: SettingsLayout,
      children: [
        { index: true, Component: DeclarationRoute },
        { path: "agents", lazy: async () => ({ Component: (await import("./Agents.js")).Agents }) },
        { path: "documents", element: <Navigate to="../number-series" replace /> },
        {
          path: "number-series",
          lazy: async () => ({ Component: (await import("./DocumentSettings.js")).DocumentSettings }),
        },
        {
          path: "chart-of-accounts",
          lazy: async () => ({ Component: (await import("./ChartOfAccounts.js")).ChartOfAccounts }),
        },
        {
          path: "posting-presets",
          lazy: async () => ({ Component: (await import("./PostingPresets.js")).PostingPresets }),
        },
        { path: "posting-defaults", element: <Navigate to="../posting-presets" replace /> },
        {
          path: "documents/appearance",
          lazy: async () => ({ Component: (await import("./Appearance.js")).Appearance }),
        },
        { path: "documents/accounts", element: <Navigate to="../bank-accounts" replace /> },
        {
          path: "bank-accounts",
          lazy: async () => ({ Component: (await import("./BankAccountSettings.js")).BankAccountSettings }),
        },
        { path: "vat", Component: VatRoute },
        { path: "registration", Component: RegistrationRoute },
        { path: "registration/complete", Component: CompleteRegistration },
      ],
    },
    { path: "inbox/:item?", lazy: async () => ({ Component: (await import("./Inbox.js")).Inbox }) },
    ...(ordersEnabled
      ? [{ path: "orders/:item?", lazy: async () => ({ Component: (await import("./Orders.js")).Orders }) }]
      : []),
    { path: "documents", Component: DocumentsRedirect },
    ...Object.entries(segments).map(([page, path]) => ({
      path,
      element: <AgendaRoute key={page} page={page as Page} />,
    })),
    { path: segments.invoice + "/new", element: <AgendaRoute key="invoice" page="invoice" form="issue" /> },
    { path: segments.purchase + "/new", element: <AgendaRoute key="purchase" page="purchase" form="receive" /> },
    { path: segments.invoice + "/:record/edit", element: <AgendaRoute key="edit-invoice" page="invoice" form="edit" /> },
    { path: segments.purchase + "/:record/edit", element: <AgendaRoute key="edit-purchase" page="purchase" form="edit" /> },
    ...(["issuedAdvance", "receivedAdvance"] as const).flatMap((page) => [
      { path: segments[page] + "/new", element: <AgendaRoute key={page} page={page} form={page} /> },
      { path: segments[page] + "/:record", element: <AgendaRoute key={page} page={page} /> },
    ]),
    ...invoiceTabs.map((suffix, tab) => ({
      path: segments.invoice + "/:record" + suffix,
      element: <AgendaRoute key="invoice" page="invoice" tab={tab} />,
    })),
    {
      path: segments.invoice + "/:record/payments/new",
      element: <AgendaRoute key="invoice" page="invoice" form="pay" />,
    },
    { path: segments.purchase + "/:record", element: <AgendaRoute key="purchase" page="purchase" /> },
  ];
}

export const routes: RouteObject[] = [
  {
    Component: App,
    children: [
      { path: "sign-in", element: <Account mode="sign-in" /> },
      { path: "sign-up", element: <Account mode="sign-up" /> },
      { path: "recover", element: <Account mode="recover" /> },
      { path: "/", Component: Home },
      {
        Component: Protected,
        children: [
          { path: "security", element: <Account mode="security" /> },
          {
            Component: Ready,
            children: [
              { path: "subjects/new", Component: SetupPage },
              { path: "subjects/:subjectId", Component: Subject, children: agendas() },
            ],
          },
        ],
      },
      { path: "*", Component: Missing },
    ],
  },
];
