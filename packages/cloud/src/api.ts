import type {
  Book,
  Contact,
  ContactInput,
  NumberSeries,
  Command,
  Company,
  Sale,
  NewCompany,
  Declaration,
  Registration,
  VatHistoryChange,
  SubjectKind,
} from "@open-accounting/ontology";
import type { RegistryResults, RegistrySuggestion } from "./ares.js";
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/server";

export type Role = "owner" | "accountant" | "reader";
export type Context = { id: string; name: string; role: Role; kind: SubjectKind; ico: string; year: string };
import type { UserProfile, Onboarding } from "./onboarding.js";
export type { UserProfile, Onboarding };
export type Session = { username: string; profile: UserProfile | null; companies: Context[] };
export type PublicStats = { year: number; users: number; invoices: number; totalCzk: string };
export type RegistrySearch = { name: string; start: number };
export type Upload = { name: string; base64: string };
export type FileInfo = { id: string; name: string; size: number; source: string | null };
export type Mutation = { requestId: string; command: Command; pdf?: Upload };
export type DocumentSettings = { series: NumberSeries; layout: "classic" | "modern"; templateId?: string };
export type DocumentSettingsChange =
  | DocumentSettings
  | Pick<DocumentSettings, "series">
  | Omit<DocumentSettings, "series">;
export type InvoiceExample = { issuer: Company; sale: Sale };
export type Workspace = { book: Book; role: Role; documents: DocumentSettings; contacts: Contact[]; files: FileInfo[] };
export type KeyAction = "backup" | "codes" | "cancel" | "remove";
export type SignInAction = "sign-in" | KeyAction;
export type MailPurpose = "sign-up" | "recover";
export type RecoveryStatus = { readyAt: number; expires: number; needsApproval: boolean; ready: boolean };
export type Security = { keys: { id: string; created: number }[]; pending: boolean };
export type AuthResult = { session: Session; codes?: string[] };
export type Enrollment = { options: PublicKeyCredentialCreationOptionsJSON };
type PendingRecovery = { recovery: RecoveryStatus };

export interface AuthApi {
  security: [undefined, Security];
  "auth/mail": [{ email: string; purpose: MailPurpose }, { sent: boolean }];
  "auth/confirm": [{ pin: string; code?: string }, Enrollment | PendingRecovery];
  "auth/resume": [{ complete: boolean }, Enrollment | PendingRecovery];
  "auth/sign-up": [RegistrationResponseJSON, AuthResult];
  "auth/enroll": [RegistrationResponseJSON, AuthResult];
  "auth/sign-in/options": [
    { action: SignInAction; target?: string },
    { options: PublicKeyCredentialRequestOptionsJSON },
  ];
  "auth/sign-in": [AuthenticationResponseJSON, AuthResult | Enrollment];
}

export interface Api extends AuthApi {
  stats: [undefined, PublicStats];
  ares: [Pick<Company, "ico">, RegistrySuggestion];
  "ares/search": [RegistrySearch, RegistryResults];
  onboarding: [Onboarding, Session];
  session: [undefined, Session | null];
  logout: [Record<string, never>, null];
  companies: [NewCompany, Context];
  declaration: [Declaration, Workspace];
  vat: [VatHistoryChange, Workspace];
  registration: [Registration, Workspace];
  documents: [DocumentSettingsChange, Workspace];
  book: [undefined, Workspace];
  contacts: [{ id?: string; contact: ContactInput }, Workspace];
  files: [{ source: string | null; upload: Upload }, Workspace];
  commands: [Mutation, Workspace];
}
