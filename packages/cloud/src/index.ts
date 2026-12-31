import { editTask, readTask, taskMembers } from "./tasks.js";
import { contactHistory, commentContact } from "./contactHistory.js";
import { loadSeriesHistory } from "./numberSeriesHistory.js";
import { updateLedgerAccount } from "./chartOfAccounts.js";
import { changeInvoice } from "./invoices.js";
import { postingPresetHistory, updatePostingPreset } from "./postingPresets.js";
import { createEconomicRegistry } from "./contactRegistry.js";
import { createVatLookup, type VatLookup } from "./vatRegistry.js";
import { InitialSubject } from "./onboarding.js";
import { listTasks } from "./taskList.js";
import { library } from "./library.js";
import { retryRecognition } from "./recognition.js";
import { jobs, original, queue } from "./imports.js";
import {
  getWork,
  permission,
  listWork,
  changeWork,
  agents,
  configureAgent,
  agentWork,
  identifyAgent,
  readAgentWork,
} from "./work.js";
import { Elysia, t } from "elysia";
import { node } from "@elysiajs/node";
import { readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { UniqueConstraintViolationException } from "@mikro-orm/core";
import { z } from "zod";
import {
  saveContact,
  simulate,
  processEvidence,
  RecognitionClassification,
  RecognitionData,
  registerEvent,
  recordDocument,
  receive,
  issue,
  recordAdvance,
  defaultSeries,
  NumberSeries,
  catalog,
  ContractError,
  ontology,
  Ico,
  Dic,
  openBusiness,
  updateVatHistory,
  identifySubject,
} from "@open-accounting/ontology";
import {
  apply,
  putContact,
  deleteContact,
  evidence,
  changeEvidence,
  attach,
  fetchFile,
  templateFile,
  check,
  createSubject,
  declare,
  changeVat,
  updateRegistration,
  updateDocuments,
  onboard,
  HttpError,
  AuthSession,
  session,
  subjectAccess,
  workspace,
  type Database,
} from "./db.js";
import { Auth, digest, emailAddress, hour, identify, lifetime, minute, type Browser } from "./auth.js";
import { createAresClient, type CompanyLookup, type CompanySearch } from "./ares.js";
import { createPublicStats } from "./stats.js";
import { templateZip } from "@open-accounting/render";
import { assetPrefix, createTemplatePreviews, previewFormat, previewPath } from "./template-preview.js";
import type { Mutation } from "./api.js";
import type { SendMail } from "./mail.js";
export type { RegistrySuggestion, RegistryResults } from "./ares.js";
export type * from "./api.js";

function bounded() {
  const limits = new Map<string, { count: number; until: number }>();
  return (key: string, max: number, window: number) => {
    const now = Date.now();
    const bucket = limits.get(key);
    if (bucket && bucket.until > now) check(++bucket.count <= max, 429, "try-later");
    else {
      for (const [k, v] of limits) if (v.until <= now) limits.delete(k);
      limits.set(key, { count: 1, until: now + window });
    }
  };
}
const mailSchema = t.Object({
  email: t.String({ maxLength: 254 }),
  purpose: t.Union([t.Literal("sign-up"), t.Literal("recover")]),
});
const signInOptionsSchema = t.Object({
  action: t.Union([
    t.Literal("sign-in"),
    t.Literal("backup"),
    t.Literal("remove"),
    t.Literal("codes"),
    t.Literal("cancel"),
  ]),
  target: t.Optional(t.String({ maxLength: 64 })),
});
// JSON Schema describes the wire data. Cross-field rules run in the ontology.
const entities = {
  ChangeSet: z.toJSONSchema(simulate.schema),
  EvidenceAction: z.toJSONSchema(processEvidence.schema),
  RecognitionClassification: z.toJSONSchema(RecognitionClassification),
  RecognitionData: z.toJSONSchema(RecognitionData),
  BusinessEvent: z.toJSONSchema(registerEvent.schema),
  ContactInput: z.toJSONSchema(saveContact.schema),
  SupportingInput: z.toJSONSchema(recordDocument.schema),
  AdvanceRequest: z.toJSONSchema(recordAdvance.schema),
  Sale: z.toJSONSchema(issue.schema),
  Purchase: z.toJSONSchema(receive.schema),
  Ico: z.toJSONSchema(Ico),
  Dic: z.toJSONSchema(Dic),
  SubjectIdentity: z.toJSONSchema(identifySubject.schema),
  InitialSubject: z.toJSONSchema(InitialSubject),
  NewCompany: z.toJSONSchema(openBusiness.schema),
  VatHistoryChange: z.toJSONSchema(updateVatHistory.schema),
};
const staticRoot = new URL("../../../webapp/dist/site/", import.meta.url);
type Config = {
  db: Database;
  origin: string;
  send: SendMail;
  lookup?: CompanyLookup;
  search?: CompanySearch;
  vatLookup?: VatLookup;
};
// Only browser routes get the app shell. API errors, missing assets and private files stay 404s.
function webPath(pathname: string) {
  return /^\/(?:sign-in|sign-up|recover|security)?\/?$/.test(pathname) || /^\/subjects(?:\/|$)/.test(pathname);
}

export function createApp({ db, origin, send, lookup, search, vatLookup = createVatLookup() }: Config) {
  const ares = createAresClient();
  const registry = createEconomicRegistry(db, lookup ?? ares.contact, search ?? ares.search, vatLookup);
  const url = new URL(origin);
  check(
    url.origin === origin && (url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "localhost")),
    500,
    "invalid-origin",
  );
  const stats = createPublicStats();
  const previews = createTemplatePreviews(origin);
  const auth = new Auth(origin, send, stats.invalidate);
  const secure = url.protocol === "https:";
  const limit = bounded();
  const app = new Elysia({ adapter: node() })
    .onError(({ error, code, set, request }) => {
      if (request.headers.get("sec-fetch-dest") === "iframe" && previewFormat(new URL(request.url).pathname) === "html") {
        const busy = error instanceof HttpError && error.status === 503;
        const message = busy ? "Vytváří se jiný náhled. Zkuste to za chvíli." : "Náhled se nepodařilo vytvořit. Zkontrolujte údaje a šablonu.";
        return new Response(message, {
          status: error instanceof HttpError ? error.status : error instanceof ContractError ? 422 : 400,
          headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
        });
      }
      if (error instanceof ContractError) {
        const status = error.malformed ? 400 : 422;
        return Response.json(
          {
            type: "about:blank",
            title: status === 400 ? "Bad Request" : "Unprocessable Content",
            status,
            error: error.code,
            errors: error.issues,
          },
          { status, headers: { "content-type": "application/problem+json" } },
        );
      }
      const [status, message] =
        error instanceof HttpError
          ? [error.status, error.message]
          : error instanceof UniqueConstraintViolationException
            ? [409, "conflict"]
            : code === "NOT_FOUND"
              ? [404, "not-found"]
              : code === "VALIDATION" || code === "PARSE"
                ? [400, "invalid-request"]
                : [500, "internal-error"];
      if (status === 500) console.error("Unhandled Cloud error", error.constructor.name);
      set.status = status;
      return { error: message };
    })
    .onRequest(({ request, set }) => {
      set.headers["cache-control"] = "no-store";
      set.headers["x-content-type-options"] = "nosniff";
      set.headers["referrer-policy"] = "no-referrer";
      const host = request.headers.get("host");
      if (
        url.hostname === "localhost" &&
        host === "127.0.0.1:" + url.port &&
        request.method === "GET" &&
        webPath(new URL(request.url).pathname)
      ) {
        const { pathname, search } = new URL(request.url);
        return Response.redirect(origin + pathname + search, 302);
      }
      const from = request.headers.get("origin");
      const path = new URL(request.url).pathname;
      check(host === url.host, 403, "invalid-origin");
      // Only signed theme resources can load without a session from a sandboxed frame.
      if (request.method === "GET" && path.startsWith(assetPrefix)) {
        const [token, ...parts] = path.slice(assetPrefix.length).split("/");
        return previews.asset(db.em.fork(), token, parts.join("/"));
      }
      // A form targeted at an iframe cannot set our custom JSON request headers.
      const contentType = request.headers.get("content-type")?.split(";")[0];
      const length = Number(request.headers.get("content-length") ?? NaN);
      const preview = previewFormat(path);
      if (request.method === "POST" && preview === "html" && contentType === "application/x-www-form-urlencoded") {
        const sameOriginFrame = request.headers.get("sec-fetch-site") === "same-origin" &&
          request.headers.get("sec-fetch-dest") === "iframe";
        check(from === origin || (from === "null" && sameOriginFrame), 403, "invalid-origin");
        check(length <= 1024 * 1024, 413, "body-too-large");
        return;
      }
      check(!from || from === origin, 403, "invalid-origin");
      if (request.method === "POST") {
        const upload = /^\/api\/companies\/[^/]+\/(files|intake|commands-with-pdf|imports)$/.test(path);
        check(request.headers.get("x-accounting") === "1" && contentType === "application/json", 415, "json-required");
        check(length <= (upload ? 7_100_000 : preview ? 512 * 1024 : 65_536), 413, "body-too-large");
      }
    })
    .derive(({ request, set }) => {
      const em = db.em.fork();
      const raw = request.headers.get("cookie") ?? "";
      const prefix = secure ? "__Host-oa_" : "oa_";
      function read(name: string) {
        return raw.match(new RegExp("(?:^|; *)" + prefix + name + "=([a-f0-9]{64})(?:;|$)"))?.[1] ?? "";
      }
      const cookies: string[] = [];
      const write = (name: string, ttl: number) => (value: string) => {
        cookies.push(
          `${prefix}${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${value ? ttl / 1000 : 0}${secure ? "; Secure" : ""}`,
        );
        set.headers["set-cookie"] = cookies;
      };
      const b: Browser = { session: read("session"), step: read("step"), recovery: read("recovery") };
      return {
        em,
        b,
        out: {
          session: write("session", lifetime),
          step: write("step", 10 * minute),
          recovery: write("recovery", 72 * hour),
        },
        actor: () => identify(em, b.session, request.headers.get("x-accounting-user")),
      };
    })
    .get("/*", async ({ request, set }) => {
      const { pathname } = new URL(request.url);
      check(webPath(pathname), 404, "not-found");
      if (pathname === "/subjects" || pathname === "/subjects/") return Response.redirect(origin + "/", 302);
      const nonce = randomBytes(18).toString("base64");

      set.headers["content-security-policy"] =
        `default-src 'self'; img-src 'self' data:; script-src 'self'; style-src 'self' 'nonce-${nonce}'; frame-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`;
      return new Response((await readFile(new URL("index.html", staticRoot), "utf8")).replace("APP_NONCE", nonce), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    })
    .get("/favicon.svg", async () => {
      return new Response(await readFile(new URL("favicon.svg", staticRoot)), {
        headers: { "content-type": "image/svg+xml" },
      });
    })
    .get("/assets/:name", async ({ params }) => {
      // Vite can preserve dots in chunk names such as index.esm-<hash>.js.
      check(/^[\w-]+(?:\.[\w-]+)*\.(js|css)$/.test(params.name), 404, "not-found");
      const contentType = params.name.endsWith(".js") ? "text/javascript" : "text/css";
      return new Response(
        await readFile(new URL("assets/" + params.name, staticRoot)).catch(() => {
          throw new HttpError(404, "not-found");
        }),
        { headers: { "content-type": contentType } },
      );
    })
    .get("/api/catalog", () => catalog)
    .get("/api/stats", ({ em }) => stats.read(em))
    .get("/api/ontology", () => ({ ...ontology, entities }))
    .get("/api/session", async ({ em, actor, b }) => (b.session ? session(em, await actor()) : Response.json(null)))
    .get("/api/security", ({ em, b }) => auth.security(em, b))
    .post(
      "/api/auth/mail",
      ({ body, em, out }) => {
        limit("mail", 50, minute);
        limit("email:" + emailAddress(body.email), 5, 10 * minute);
        return auth.mail(em, out, body);
      },
      { body: mailSchema },
    )
    .post("/api/auth/confirm", ({ em, b, out, body }) => auth.confirm(em, b, out, body), {
      body: t.Object({ pin: t.String({ pattern: "^[0-9]{8}$" }), code: t.Optional(t.String({ maxLength: 80 })) }),
    })
    .post("/api/auth/resume", ({ em, b, out, body }) => auth.resume(em, b, out, body.complete), {
      body: t.Object({ complete: t.Boolean() }),
    })
    .post("/api/auth/sign-up", ({ em, b, out, body }) => auth.signUp(em, b, out, body as Parameters<Auth["signUp"]>[3]))
    .post("/api/auth/enroll", ({ em, b, out, body }) => auth.enroll(em, b, out, body as Parameters<Auth["enroll"]>[3]))
    .post(
      "/api/auth/sign-in/options",
      ({ em, b, out, body }) => {
        limit("sign-in", 120, minute);
        return auth.signInOptions(em, b, out, body);
      },
      { body: signInOptionsSchema },
    )
    .post("/api/auth/sign-in", ({ em, b, out, body }) => auth.signIn(em, b, out, body as Parameters<Auth["signIn"]>[3]))
    .post("/api/logout", async ({ em, b, out }) => {
      await em.nativeDelete(AuthSession, { id: digest(b.session) });
      out.session("");
      out.step("");
      return { ok: true };
    })
    .post(
      "/api/ares",
      async ({ actor, body }) => {
        await actor();
        check(Ico.safeParse(body.ico).success, 400, "invalid-ico");
        return (lookup ?? ares.lookup)(body.ico);
      },
      { body: t.Object({ ico: t.String() }) },
    )
    .post(
      "/api/ares/search",
      async ({ actor, body }) => {
        const user = await actor();
        limit("ares-search:" + user.id, 30, minute);
        return body.contact ? registry.byName(body) : (search ?? ares.search)(body);
      },
      {
        body: t.Object({
          name: t.String({ minLength: 3, maxLength: 160 }),
          start: t.Integer({ minimum: 0, maximum: 995 }),
          contact: t.Optional(t.Boolean()),
        }),
      },
    )
    // Parse in the service so Zod issue paths and rule identifiers survive the HTTP boundary.
    .post("/api/onboarding", async ({ em, actor, body }) =>
      onboard(em, await actor(), body, lookup ?? ares.lookup, vatLookup),
    )
    .post("/api/companies", async ({ em, actor, body }) =>
      createSubject(em, await actor(), body, lookup ?? ares.lookup, vatLookup),
    )
    .post("/api/companies/:id/documents", async ({ em, actor, params, body }) =>
      updateDocuments(em, await actor(), params.id, body),
    )
    .post("/api/companies/:id/chart-of-accounts", async ({ em, actor, params, body }) =>
      updateLedgerAccount(em, await actor(), params.id, body),
    )
    .post("/api/companies/:id/posting-presets", async ({ em, actor, params, body }) =>
      updatePostingPreset(em, await actor(), params.id, body),
    )
    .get("/api/companies/:id/posting-presets/:preset/history", async ({ em, actor, params }) =>
      postingPresetHistory(em, await actor(), params.id, params.preset),
    )
    .get("/api/companies/:id/number-series/:series/history", async ({ em, actor, params }) => {
      const { unit } = await subjectAccess(em, await actor(), params.id);
      const series = NumberSeries.parse(unit.identity.documents?.series ?? defaultSeries());
      const history = await loadSeriesHistory(em, params.id, series);
      const entries = history.entries(params.series);
      check(entries.length, 404, "unknown-number-series");
      return entries;
    })
    .post("/api/companies/:id/registration", async ({ em, actor, params, body }) =>
      updateRegistration(em, await actor(), params.id, body),
    )
    .post("/api/companies/:id/vat", async ({ em, actor, params, body }) =>
      changeVat(em, await actor(), params.id, body, lookup ?? ares.lookup),
    )
    .post("/api/companies/:id/declaration", async ({ em, actor, params, body }) =>
      declare(em, await actor(), params.id, body),
    )
    .get("/api/companies/:id/task-members", async ({ em, actor, params }) => taskMembers(em, await actor(), params.id))
    .get("/api/companies/:id/tasks", async ({ em, actor, params, query }) =>
      listTasks(em, await actor(), params.id, query),
    )
    .get("/api/companies/:id/tasks/:task", async ({ em, actor, params }) =>
      readTask(em, await actor(), params.id, params.task),
    )
    .post("/api/companies/:id/tasks", async ({ em, actor, params, body }) => {
      const result = await editTask(em, await actor(), params.id, body);
      if (result.task.status === "closed" && result.task.outcome === "done") stats.invalidate();
      return result;
    })
    .get("/api/companies/:id/agent/tasks", async ({ em, params, request, query }) => {
      const { account } = await identifyAgent(em, params.id, request.headers.get("authorization"));
      return listTasks(em, account, params.id, query);
    })
    .get("/api/companies/:id/agent/tasks/:task", async ({ em, params, request }) => {
      const { account, agent } = await identifyAgent(em, params.id, request.headers.get("authorization"));
      return readTask(em, account, params.id, params.task, agent.id);
    })
    .post("/api/companies/:id/agent/tasks", async ({ em, params, body, request }) => {
      const { account, agent } = await identifyAgent(em, params.id, request.headers.get("authorization"));
      return editTask(em, account, params.id, body, agent.id);
    })
    .get("/api/companies/:id/imports", async ({ em, actor, params }) => jobs(em, await actor(), params.id))
    .post("/api/companies/:id/imports", async ({ em, actor, params, body }) =>
      queue(em, await actor(), params.id, body),
    )
    .get("/api/companies/:id/imports/:job/source", async ({ em, actor, params }) =>
      original(em, await actor(), params.id, params.job, db),
    )
    .get("/api/companies/:id/work", async ({ em, actor, params, query }) =>
      listWork(em, await actor(), params.id, query),
    )
    .get("/api/companies/:id/work/:work", async ({ em, actor, params, query }) =>
      getWork(em, await actor(), params.id, params.work, query.revision),
    )
    .post("/api/companies/:id/work", async ({ em, actor, params, body }) => {
      const result = await changeWork(em, await actor(), params.id, body);
      if (result.work.phase === "committed") stats.invalidate();
      return result;
    })
    .get("/api/companies/:id/agents", async ({ em, actor, params }) => agents(em, await actor(), params.id))
    .post("/api/companies/:id/agents", async ({ em, actor, params, body }) =>
      configureAgent(em, await actor(), params.id, body),
    )
    .get("/api/companies/:id/agent/inbox", async ({ em, request, params }) => {
      const { account } = await identifyAgent(em, params.id, request.headers.get("authorization"));
      return evidence(em, account, params.id);
    })
    .get("/api/companies/:id/agent/files/:file", async ({ em, request, params }) => {
      const { account } = await identifyAgent(em, params.id, request.headers.get("authorization"));
      const file = await fetchFile(em, account, params.id, params.file);
      check(file.source === "intake", 404, "not-found");
      return new Response(new Uint8Array(file.contents), {
        headers: {
          "content-type": "application/octet-stream",
          "content-security-policy": "sandbox; default-src 'none'",
          "content-disposition": "attachment",
        },
      });
    })
    .get("/api/companies/:id/agent/work/:work", async ({ em, params, request }) =>
      readAgentWork(em, params.id, request.headers.get("authorization"), params.work),
    )
    .post("/api/companies/:id/agent", async ({ em, body, params, request }) => {
      limit("agent:" + params.id, 180, minute);
      const result = await agentWork(em, params.id, request.headers.get("authorization"), body);
      if ("phase" in result && result.phase === "committed") stats.invalidate();
      return result;
    })
    .get("/api/companies/:id/library", async ({ em, actor, params }) => library(em, await actor(), params.id))
    .post("/api/companies/:id/library/:file/recognize", async ({ em, actor, params }) => {
      const user = await actor();
      limit("recognize:" + user.id, 60, minute);
      return retryRecognition(em, user, params.id, params.file);
    })
    .get("/api/companies/:id/evidence", async ({ em, actor, params }) => evidence(em, await actor(), params.id))
    .post("/api/companies/:id/evidence", async ({ em, actor, params, body }) =>
      changeEvidence(em, await actor(), params.id, body),
    )
    .post("/api/companies/:id/intake", async ({ em, actor, params, body }) =>
      changeEvidence(em, await actor(), params.id, body, true),
    )
    .post("/api/companies/:id/contacts/registry", async ({ em, actor, params, body }) => {
      const user = await actor();
      const role = await permission(em, user, params.id);
      check(role !== "reader", 403, "write-access-denied");
      limit("registry:" + user.id, 30, minute);
      return "ico" in body ? registry.byIco(body.ico) : registry.byDic(body.dic);
    }, { body: t.Union([t.Object({ ico: t.String() }), t.Object({ dic: t.String() })]) })
    .get("/api/companies/:id/contacts/:contact/history", async ({ em, actor, params }) =>
      contactHistory(em, await actor(), params.id, params.contact),
    )
    .post("/api/companies/:id/contacts/:contact/comments", async ({ em, actor, params, body }) =>
      commentContact(em, await actor(), params.id, params.contact, body),
    )
    .post("/api/companies/:id/contacts/:contact/delete", async ({ em, actor, params, body }) =>
      deleteContact(em, await actor(), params.id, params.contact, body),
    )
    .post("/api/companies/:id/contacts", async ({ em, actor, params, body }) =>
      putContact(em, await actor(), params.id, body),
    )
    .post("/api/companies/:id/files", async ({ em, actor, params, body }) => attach(em, await actor(), params.id, body))
    .post("/api/companies/:id/commands-with-pdf", async ({ em, actor, params, body }) => {
      const mutation = body as Mutation;
      check(mutation?.pdf, 400, "invalid-upload");
      const ws = await apply(em, await actor(), params.id, mutation);
      if (mutation.command.type === "receive") stats.invalidate();
      return ws;
    })
    .get("/api/companies/:id/templates/:templateId/download.zip", async ({ em, actor, params }) => {
      await subjectAccess(em, await actor(), params.id);
      const template = await templateFile(em, params.id, params.templateId);
      return new Response(new Uint8Array(templateZip(template)), {
        headers: { "content-type": "application/zip", "content-disposition": "attachment" },
      });
    })
    .get("/api/companies/:id/files/:file", async ({ em, actor, params }) => {
      const file = await fetchFile(em, await actor(), params.id, params.file);
      return new Response(new Uint8Array(file.contents), {
        headers: {
          "content-type": "application/octet-stream",
          "content-security-policy": "sandbox; default-src 'none'",
          "content-disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(file.name),
        },
      });
    })
    .post(`${previewPath}.html`, async ({ em, actor, params, body }) =>
      previews.render(em, await actor(), params, body, "html"),
    )
    .post(`${previewPath}.pdf`, async ({ em, actor, params, body }) =>
      previews.render(em, await actor(), params, body, "pdf"),
    )
    .get("/api/companies/:id/book", async ({ em, actor, params }) => workspace(em, await actor(), params.id))
    .post("/api/companies/:id/invoices", async ({ em, actor, params, body }) => {
      const updated = await changeInvoice(em, await actor(), params.id, body);
      stats.invalidate();
      return updated;
    })
    .post("/api/companies/:id/commands", async ({ em, actor, params, body }) => {
      check(body && typeof body === "object", 400, "invalid-request");
      const mutation = body as Mutation;
      const updated = await apply(em, await actor(), params.id, mutation);
      if (mutation.command.type === "issue" || mutation.command.type === "receive") stats.invalidate();
      return updated;
    });
  return app;
}
