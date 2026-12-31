import type { MailPurpose, Session } from "@open-accounting/cloud";

// Keep existing trade history readable while the order workflow is hidden.
export const ordersEnabled = false;

export const pages = {
  invoice: "Vydané faktury",
  purchase: "Přijaté faktury",
  issuedAdvance: "Vydané zálohové faktury",
  receivedAdvance: "Přijaté zálohové faktury",
  people: "Kontakty",
  journal: "Účetní deník",
};
export type Page = keyof typeof pages;
export const segments = {
  invoice: "invoices/issued",
  purchase: "invoices/received",
  issuedAdvance: "invoices/issued-advances",
  receivedAdvance: "invoices/received-advances",
  people: "contacts",
  journal: "journal",
} satisfies Record<Page, string>;
export const invoiceTabs = ["", "/items", "/postings", "/payments"] as const;
export type AdvancePage = "issuedAdvance" | "receivedAdvance";
export function isAdvance(page: string): page is AdvancePage {
  return page === "issuedAdvance" || page === "receivedAdvance";
}
export type DocumentPage = "invoice" | "purchase" | AdvancePage;
export type AuthMode = "sign-in" | MailPurpose | "security";
export const subjectRoot = (id: string) => "/subjects/" + encodeURIComponent(id);
const lastSubject = "open-accounting-subject";

export function hasWorkspace(session: Session | null) {
  return !!session?.profile && session.companies.length > 0;
}

// Each tab remembers only a subject ID. The current memberships decide whether it can be reopened.
export function rememberSubject(id: string) {
  try {
    sessionStorage.setItem(lastSubject, id);
  } catch {
    // Storage can be disabled. Explicit workspace links still work.
  }
}

export function startPath(session: Session, target?: string) {
  if (!hasWorkspace(session)) return "/";
  if (target) return target;
  let recent: string | null = null;
  try {
    recent = sessionStorage.getItem(lastSubject);
  } catch {
    // Fall back to the first available subject.
  }
  const company = session.companies.find((c) => c.id === recent) ?? session.companies[0];
  return subjectRoot(company.id);
}

export const agendaPath = (root: string, page: Page) => root + "/" + segments[page];

// Numbers are unique in their register. Escape reserved segments and distinguish a literal
// "%2F" from a slash when React Router decodes route parameters.
export function documentPath(root: string, page: DocumentPage, id: string, tab = 0) {
  const number = id.slice(id.indexOf("/") + 1);
  const escaped = /^(?:new$|\.{1,2}$|~)/i.test(number) ? "~" + number : number;
  return (
    agendaPath(root, page) +
    "/" +
    encodeURIComponent(escaped.replaceAll("%", "%25")) +
    (page === "invoice" ? invoiceTabs[tab] : "")
  );
}
export function documentId(page: Page, record?: string) {
  if (!record) return "";
  return page + "/" + record.replace(/^~/, "").replaceAll("%25", "%");
}
