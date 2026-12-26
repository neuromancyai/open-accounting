import type { RouteObject } from "react-router";
import { Account, App, Ready, Home, Missing, Protected, SetupPage } from "./App.js";
import { AgendaRoute, DeclarationRoute, SettingsLayout, Subject, Overview } from "./Workspace.js";
import { VatRoute } from "./VatRoute.js";
import { RegistrationRoute } from "./RegistrationRoute.js";
import { invoiceTabs, segments, type Page } from "./paths.js";

function agendas(): RouteObject[] {
  return [
    { index: true, Component: Overview },
    {
      path: "settings",
      Component: SettingsLayout,
      children: [
        { index: true, Component: DeclarationRoute },
        {
          path: "documents",
          lazy: async () => ({ Component: (await import("./DocumentSettings.js")).DocumentSettings }),
        },
        {
          path: "documents/appearance",
          lazy: async () => ({ Component: (await import("./Appearance.js")).Appearance }),
        },
        { path: "vat", Component: VatRoute },
        { path: "registration", Component: RegistrationRoute },
      ],
    },
    ...Object.entries(segments).map(([page, path]) => ({
      path,
      element: <AgendaRoute key={page} page={page as Page} />,
    })),
    { path: segments.invoice + "/new", element: <AgendaRoute key="invoice" page="invoice" form="issue" /> },
    { path: segments.purchase + "/new", element: <AgendaRoute key="purchase" page="purchase" form="receive" /> },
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
    { path: segments.bank + "/:record", element: <AgendaRoute key="bank" page="bank" /> },
  ];
}

export const routes: RouteObject[] = [
  { path: "/laws", lazy: async () => ({ Component: (await import("./Catalog.js")).Catalog }) },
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
