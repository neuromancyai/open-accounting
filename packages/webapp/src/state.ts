import { configureStore, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";
import { useDispatch, useSelector } from "react-redux";
import type {
  Context,
  Api,
  InvoiceExample,
  Mutation,
  RegistrySuggestion,
  RegistryResults,
  RegistrySearch,
  Onboarding,
  PublicStats,
  Session,
  Workspace,
} from "@open-accounting/cloud";
import type { NewCompany, Declaration, Registration, VatHistoryChange } from "@open-accounting/ontology";

export type Scope = { username: string; company: string };
const identity = (username: string) => ({ "x-accounting-user": username });
const post = (url: string, body: unknown, username?: string) => ({
  url,
  method: "POST",
  body,
  headers: username ? identity(username) : undefined,
});
const headers = { "x-accounting": "1", "content-type": "application/json" };

// A workspace belongs to one signed-in identity and one company. Never reuse data across a switch.
export const api = createApi({
  baseQuery: fetchBaseQuery({
    baseUrl: "/api/",
    prepareHeaders(request) {
      for (const [name, value] of Object.entries(headers)) request.set(name, value);
    },
  }),
  keepUnusedDataFor: 0,
  tagTypes: ["Session", "Workspace"],
  endpoints: (build) => ({
    stats: build.query<PublicStats, void>({ query: () => "stats" }),
    session: build.query<Session | null, void>({
      async queryFn(_arg, _api, _extra, request) {
        const response = await request("session");
        if (response.error?.status === 401) return { data: null };
        if (response.error) return { error: response.error };
        return { data: response.data as Session };
      },
      providesTags: ["Session"],
    }),
    workspace: build.query<Workspace, Scope>({
      query: (scope) => ({ url: `companies/${scope.company}/book`, headers: identity(scope.username) }),
      providesTags: ["Workspace"],
    }),
    onboard: build.mutation<Session, { username: string; data: Onboarding }>({
      query: ({ username, data }) => post("onboarding", data, username),
    }),
    searchAres: build.mutation<RegistryResults, { username: string; filter: RegistrySearch }>({
      query: ({ username, filter }) => post("ares/search", filter, username),
    }),
    createCompany: build.mutation<Context, { username: string; data: NewCompany }>({
      query: ({ username, data }) => post("companies", data, username),
    }),
    putContact: build.mutation<Workspace, { scope: Scope; data: Api["contacts"][0] }>({
      query: ({ scope, data }) => post(`companies/${scope.company}/contacts`, data, scope.username),
    }),
    upload: build.mutation<Workspace, { scope: Scope; data: Api["files"][0] }>({
      query: ({ scope, data }) => post(`companies/${scope.company}/files`, data, scope.username),
    }),
    renderTemplate: build.query<
      { body: string; css: string },
      { scope: Scope; template: string; invoice: string | InvoiceExample }
    >({
      query: ({ scope, template, invoice }) =>
        typeof invoice === "string"
          ? {
              url: `companies/${scope.company}/templates/${template}/render`,
              headers: identity(scope.username),
              params: { invoice },
            }
          : post(`companies/${scope.company}/templates/${template}/preview`, invoice, scope.username),
    }),
    updateDocuments: build.mutation<Workspace, { scope: Scope; data: Api["documents"][0] }>({
      query: ({ scope, data }) => post(`companies/${scope.company}/documents`, data, scope.username),
    }),
    updateRegistration: build.mutation<Workspace, { scope: Scope; data: Registration }>({
      query: ({ scope, data }) => post(`companies/${scope.company}/registration`, data, scope.username),
    }),
    updateVat: build.mutation<Workspace, { scope: Scope; data: VatHistoryChange }>({
      query: ({ scope, data }) => post(`companies/${scope.company}/vat`, data, scope.username),
    }),
    declare: build.mutation<Workspace, { scope: Scope; data: Declaration }>({
      query: ({ scope, data }) => post(`companies/${scope.company}/declaration`, data, scope.username),
    }),
    lookup: build.mutation<RegistrySuggestion, { username: string; ico: string }>({
      query: ({ username, ico }) => post("ares", { ico }, username),
    }),
    command: build.mutation<Workspace, { scope: Scope; data: Mutation }>({
      query: ({ scope, data }) =>
        post(`companies/${scope.company}/${data.pdf ? "commands-with-pdf" : "commands"}`, data, scope.username),
    }),
    logout: build.mutation<{ ok: true }, void>({ query: () => post("logout", {}) }),
  }),
});

// Navigation belongs to React Router. Only cross-page notices live alongside the API cache.
const view = createSlice({
  name: "view",
  initialState: { notice: "" },
  reducers: {
    notify(state, action: PayloadAction<string>) {
      state.notice = action.payload;
    },
  },
});
export const actions = view.actions;
export const createStore = () =>
  configureStore({
    reducer: { view: view.reducer, [api.reducerPath]: api.reducer },
    middleware: (getDefault) => getDefault().concat(api.middleware),
    devTools: false,
  });
export const store = createStore();
export const useAppDispatch = useDispatch.withTypes<typeof store.dispatch>();
export const useAppSelector = useSelector.withTypes<ReturnType<typeof store.getState>>();
