import type { TaskBucket, TaskDetail, TaskInput, TaskList } from "@open-accounting/cloud";
import type { AgentView, WorkAction, WorkDetail, WorkHeader, ImportView } from "@open-accounting/cloud";
import { configureStore, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";
import { useDispatch, useSelector } from "react-redux";
import type {
  Context,
  ContactHistoryEntry,
  PostingPresetHistoryEntry,
  RegistryPreview,
  Api,
  Library,
  Mutation,
  RegistrySuggestion,
  RegistryResults,
  RegistrySearch,
  Onboarding,
  PublicStats,
  Session,
  Workspace,
} from "@open-accounting/cloud";
import type { Declaration, Registration, VatHistoryChange } from "@open-accounting/ontology";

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
  tagTypes: ["Session", "Workspace", "Work", "Evidence", "Library", "Agents", "Imports", "Tasks", "ContactHistory"],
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
    tasks: build.query<
      TaskList,
      { scope: Scope; status: TaskBucket; page: number; author?: string; assignee?: string }
    >({
      query: ({ scope, ...params }) => ({
        url: "companies/" + scope.company + "/tasks",
        headers: identity(scope.username),
        params,
      }),
      providesTags: [{ type: "Tasks", id: "list" }],
    }),
    taskMembers: build.query<{ id: string; name: string }[], Scope>({
      query: (scope) => ({ url: "companies/" + scope.company + "/task-members", headers: identity(scope.username) }),
    }),
    task: build.query<TaskDetail, { scope: Scope; id: string }>({
      query: ({ scope, id }) => ({
        url: "companies/" + scope.company + "/tasks/" + id,
        headers: identity(scope.username),
      }),
      providesTags: ["Tasks"],
    }),
    editTask: build.mutation<TaskDetail, { scope: Scope; data: TaskInput }>({
      query: ({ scope, data }) => post("companies/" + scope.company + "/tasks", data, scope.username),
      invalidatesTags: (result, _error, { data }) => {
        if (!result) return data.type === "open" ? [] : ["Tasks"];
        const list = { type: "Tasks", id: "list" } as const;
        if (data.type !== "close" || !data.decisions?.length)
          return "sources" in data || ["close", "delete", "reopen"].includes(data.type) ? [list, "Library"] : [list];
        return data.decisions.some((d) => d.accept)
          ? [list, "Work", "Workspace", "Evidence", "Library", "Imports"]
          : [list, "Work", "Library"];
      },
    }),
    workList: build.query<
      { rows: WorkHeader[]; count: number },
      { scope: Scope; phase: string; page: number; job?: string }
    >({
      query: ({ scope, ...params }) => ({
        url: "companies/" + scope.company + "/work",
        headers: identity(scope.username),
        params,
      }),
      providesTags: ["Work"],
    }),
    workDetail: build.query<WorkDetail, { scope: Scope; id: string; revision?: number }>({
      query: ({ scope, id, revision }) => ({
        url: "companies/" + scope.company + "/work/" + id,
        headers: identity(scope.username),
        params: { revision },
      }),
    }),
    updateWork: build.mutation<WorkDetail, { scope: Scope; data: WorkAction }>({
      query: ({ scope, data }) => post("companies/" + scope.company + "/work", data, scope.username),
      invalidatesTags: (result, _error, { data }) =>
        result
          ? data.type === "commit"
            ? ["Workspace", "Evidence", "Library", "Work", "Tasks", "Imports"]
            : ["Work", "Tasks"]
          : [],
    }),
    agents: build.query<AgentView[], Scope>({
      query: (scope) => ({ url: "companies/" + scope.company + "/agents", headers: identity(scope.username) }),
      providesTags: ["Agents"],
    }),
    agentPolicy: build.mutation<
      { agent: AgentView; token?: string },
      {
        scope: Scope;
        data: { type: "create"; name: string } | { type: "revoke"; id: string };
      }
    >({
      query: ({ scope, data }) => post("companies/" + scope.company + "/agents", data, scope.username),
      invalidatesTags: ["Agents", "Work"],
    }),
    imports: build.query<ImportView[], Scope>({
      query: (scope) => ({ url: "companies/" + scope.company + "/imports", headers: identity(scope.username) }),
      providesTags: ["Imports"],
    }),
    queue: build.mutation<
      ImportView,
      {
        scope: Scope;
        data:
          | { type: "start"; id: string; name: string; size: number }
          | { type: "chunk"; id: string; offset: number; base64: string }
          | { type: "source"; id: string; document: string }
          | { type: "cancel"; id: string };
      }
    >({
      query: ({ scope, data }) => post("companies/" + scope.company + "/imports", data, scope.username),
      invalidatesTags: (r, _err, { data }) =>
        data.type === "chunk" && r?.phase === "uploading" ? [] : ["Imports", "Work", "Library"],
    }),
    library: build.query<Library, Scope>({
      providesTags: ["Library"],
      query: (scope) => ({ url: `companies/${scope.company}/library`, headers: identity(scope.username) }),
    }),
    evidence: build.query<Api["evidence"][1], Scope>({
      providesTags: ["Evidence"],
      query: (scope) => ({ url: "companies/" + scope.company + "/evidence", headers: identity(scope.username) }),
    }),
    processEvidence: build.mutation<Api["evidence"][1], { scope: Scope; data: Api["evidence"][0] | Api["intake"][0] }>({
      query: ({ scope, data }) =>
        post("companies/" + scope.company + ("upload" in data ? "/intake" : "/evidence"), data, scope.username),
      invalidatesTags: (result, _error, { data }) => {
        if (!result) return [];
        if ("upload" in data) return ["Library"];
        return data.action.type === "review" && data.action.status === "archived"
          ? ["Workspace", "Library", "Tasks", "Imports"]
          : [];
      },
    }),
    onboard: build.mutation<Session, { username: string; data: Onboarding }>({
      query: ({ username, data }) => post("onboarding", data, username),
    }),
    searchAres: build.mutation<RegistryResults, { username: string; filter: RegistrySearch & { contact?: boolean } }>({
      query: ({ username, filter }) => post("ares/search", filter, username),
    }),
    createCompany: build.mutation<Context, { username: string; data: Api["companies"][0] }>({
      query: ({ username, data }) => post("companies", data, username),
    }),
    putContact: build.mutation<Workspace, { scope: Scope; data: Api["contacts"][0] }>({
      query: ({ scope, data }) => post(`companies/${scope.company}/contacts`, data, scope.username),
      invalidatesTags: (result) => result ? ["ContactHistory"] : [],
    }),
    deleteContact: build.mutation<Workspace, { scope: Scope } & Api["deleteContact"][0]>({
      query: ({ scope, contactId, revision }) =>
        post(`companies/${scope.company}/contacts/${contactId}/delete`, { revision }, scope.username),
    }),
    contactRegistry: build.query<RegistryPreview, { scope: Scope } & ({ ico: string } | { dic: string })>({
      // Keep the lookup result available while the search dialog hands off to the detail route.
      keepUnusedDataFor: 60,
      query: ({ scope, ...lookup }) => post(`companies/${scope.company}/contacts/registry`, lookup, scope.username),
    }),
    contactHistory: build.query<ContactHistoryEntry[], { scope: Scope; contactId: string }>({
      query: ({ scope, contactId }) => ({
        url: `companies/${scope.company}/contacts/${contactId}/history`,
        headers: identity(scope.username),
      }),
      providesTags: ["ContactHistory", "Workspace"],
    }),
    commentContact: build.mutation<ContactHistoryEntry[], { scope: Scope; contactId: string; text: string }>({
      query: ({ scope, contactId, text }) =>
        post(`companies/${scope.company}/contacts/${contactId}/comments`, { text }, scope.username),
    }),
    upload: build.mutation<Workspace, { scope: Scope; data: Api["files"][0] }>({
      query: ({ scope, data }) => post(`companies/${scope.company}/files`, data, scope.username),
      invalidatesTags: (result, _error, { data }) => (result && data.source ? ["Library", "Evidence"] : []),
    }),
    updateDocuments: build.mutation<Workspace, { scope: Scope; data: Api["documents"][0] }>({
      query: ({ scope, data }) => post(`companies/${scope.company}/documents`, data, scope.username),
    }),
    updateLedgerAccount: build.mutation<Api["chart-of-accounts"][1], { scope: Scope; change: Api["chart-of-accounts"][0] }>({
      query: ({ scope, change }) => post(`companies/${scope.company}/chart-of-accounts`, change, scope.username),
      invalidatesTags: (result, error) => result || error?.status === 409 ? ["Workspace"] : [],
    }),
    updatePostingPreset: build.mutation<Api["posting-presets"][1], { scope: Scope; change: Api["posting-presets"][0] }>({
      query: ({ scope, change }) => post(`companies/${scope.company}/posting-presets`, change, scope.username),
      invalidatesTags: (result, error) => result || error?.status === 409 ? ["Workspace"] : [],
    }),
    postingPresetHistory: build.query<PostingPresetHistoryEntry[], { scope: Scope; id: string }>({
      query: ({ scope, id }) => ({
        url: `companies/${scope.company}/posting-presets/${encodeURIComponent(id)}/history`,
        headers: identity(scope.username),
      }),
      providesTags: ["Workspace"],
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
    changeInvoice: build.mutation<Workspace, { scope: Scope; data: Api["invoices"][0] }>({
      query: ({ scope, data }) => post(`companies/${scope.company}/invoices`, data, scope.username),
      invalidatesTags: (result) => result ? ["Library", "Evidence", "Work"] : [],
    }),
    command: build.mutation<Workspace, { scope: Scope; data: Mutation }>({
      query: ({ scope, data }) =>
        post(`companies/${scope.company}/${data.pdf ? "commands-with-pdf" : "commands"}`, data, scope.username),
      invalidatesTags: (result, _error, { data }) =>
        result && (data.pdf || data.evidenceId) ? ["Library", "Evidence"] : [],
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
