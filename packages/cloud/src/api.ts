import type { InvoiceLayout } from "@open-accounting/render/themes";
import type { RecognitionResult } from "@open-accounting/intelligence";
import type { ChangeSet, Preview, WorkOperation } from "@open-accounting/ontology";
import type {
  Book,
  EvidenceState,
  EvidenceAction,
  EvidenceReferences,
  RecognitionData,
  Contact,
  ContactInput,
  EconomicSubject,
  RegisteredBankAccount,
  NumberedKind,
  NumberRule,
  NumberSeries,
  LedgerAccount,
  LedgerAccountInput,
  PostingDefaults,
  PostingPreset,
  PostingPresetInput,
  PostingPresetRef,
  Command,
  Company,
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

export type { RecognitionDifference } from "@open-accounting/intelligence";
export type Role = "owner" | "accountant" | "reader";
export type Context = { id: string; name: string; role: Role; kind: SubjectKind; ico: string; year: string };
import type { UserProfile, Onboarding } from "./onboarding.js";
export type { UserProfile, Onboarding };
export type Session = { username: string; profile: UserProfile | null; companies: Context[] };
export type PublicStats = { year: number; users: number; invoices: number; totalCzk: string };
export type RegistrySearch = { name: string; start: number };
export type Upload = { name: string; base64: string };
export type FileInfo = { id: string; name: string; size: number; source: string | null; attachmentOnly?: boolean; templateName?: string };
export type RecognitionView =
  | { status: "queued" | "processing" | "unsupported" | "unconfigured" | "failed" | "legacy" }
  | { status: "recognized"; method: "ai"; comparison: RecognitionResult; at: number }
  // Local ISDOC and previously stored single-pass AI transcriptions.
  | { status: "recognized"; method: "ai" | "isdoc"; data: RecognitionData; at: number; comparison?: never };
export type Library = EvidenceReferences & { recognition: Record<string, RecognitionView> };
export type Mutation = { requestId: string; command: Command; pdf?: Upload; supplyId?: string; evidenceId?: string };
export type InvoiceChange = { id: string; revision: number } & (
  | { type: "update"; command: Extract<Command, { type: "issue" | "receive" }> }
  | { type: "delete" }
);
export type DocumentSettings = {
  series: NumberSeries;
  chartOfAccounts: LedgerAccount[];
  postingDefaults: PostingDefaults;
  deletedLedgerAccountRevisions?: Record<string, number>;
  postingPresets: PostingPreset[];
  postingPresetVersion?: 2;
  layout: InvoiceLayout;
  templateId?: string;
  bankAccounts?: RegisteredBankAccount[];
};
export type DocumentSettingsChange =
  | Pick<DocumentSettings, "postingDefaults">
  | Pick<DocumentSettings, "series" | "layout" | "templateId">
  | { series: NumberSeries; previous?: { id: string; version: number }[] }
  | Pick<DocumentSettings, "layout" | "templateId">
  | { bankAccounts: RegisteredBankAccount[] };
export type LedgerAccountChange =
  | { type: "create"; data: LedgerAccountInput }
  | { type: "update"; data: LedgerAccountInput; revision: number }
  | { type: "delete"; code: string; revision: number };
export type PostingPresetChange =
  | { type: "create"; data: PostingPresetInput }
  | ({ type: "update"; data: PostingPresetInput } & PostingPresetRef)
  | ({ type: "retire" } & PostingPresetRef);
export type Workspace = { book: Book; role: Role; documents: DocumentSettings; contacts: Contact[]; files: FileInfo[] };
export type RegistryPreview = EconomicSubject;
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
  companies: [NonNullable<Onboarding["company"]>, Context];
  declaration: [Declaration, Workspace];
  vat: [VatHistoryChange, Workspace];
  registration: [Registration, Workspace];
  documents: [DocumentSettingsChange, Workspace];
  "chart-of-accounts": [LedgerAccountChange, LedgerAccount[]];
  "posting-presets": [PostingPresetChange, PostingPreset[]];
  book: [undefined, Workspace];
  evidence: [{ requestId: string; action: EvidenceAction; revision: number }, EvidenceState];
  intake: [{ requestId: string; upload: Upload }, EvidenceState];
  contacts: [{ id?: string; revision?: number; contact: ContactInput }, Workspace];
  deleteContact: [{ contactId: string; revision: number }, Workspace];
  files: [{ source: string | null; upload: Upload }, Workspace];
  commands: [Mutation, Workspace];
  invoices: [InvoiceChange, Workspace];
}

export type Actor = {
  type: "user" | "agent" | "import";
  id: string;
  name: string;
  user: string;
  authorizedBy?: string;
};
export type ContactHistoryEntry =
  | { type: "initial"; after: Contact }
  | { type: "change"; actor: Actor; time: number; before: Contact | null; after: Contact }
  | { type: "comment"; actor: Actor; time: number; text: string };
type HistoricalSeries = NumberRule & { defaultKinds: NumberedKind[] };
export type NumberSeriesHistoryEntry =
  | { type: "initial"; after: HistoricalSeries }
  | { type: "change"; actor: Actor; time: number; before: HistoricalSeries | null; after: HistoricalSeries }
  | { type: "removed"; actor: Actor; time: number; before: HistoricalSeries; after: null };
export type PostingPresetHistoryEntry =
  | { type: "initial"; after: PostingPreset }
  | { type: "change"; actor: Actor; time: number; before: PostingPreset | null; after: PostingPreset }
  | { type: "retired"; actor: Actor; time: number; before: PostingPreset; after: null };
export type Phase = "draft" | "review" | "committed" | "discarded" | "stale";
export type WorkSnapshot = {
  author: Actor;
  change: ChangeSet;
  preview: Preview | null;
  reason?: string;
  job?: string;
  line?: number;
  fingerprint?: string;
  automatic?: boolean;
  immediate?: boolean;
  task?: string;
};
export type WorkHeader = {
  id: string;
  title: string;
  phase: Phase;
  revision: number;
  time: number;
  actor: Actor;
  count: number;
  subjectLabel?: string;
  job?: string;
};
export type WorkRevision = WorkHeader & { snapshot: WorkSnapshot };
export type WorkDetail = {
  work: WorkRevision;
  history: WorkHeader[];
  sourceRemoved?: boolean;
  projection?: { workspace: Workspace; evidence: EvidenceState };
  issues?: { code: string; pointer: string }[];
  changed?: boolean;
  preview?: Preview;
};
export type WorkAction =
  | { type: "start"; id: string; change: ChangeSet; task?: string }
  | { type: "append"; id: string; revision: number; operation: WorkOperation }
  | { type: "replace"; id: string; revision: number; change: ChangeSet }
  | { type: "submit" | "commit" | "discard" | "refresh"; id: string; revision: number; reason?: string };
export type AgentView = { id: string; name: string; automatic: boolean; active: boolean };
export type ImportView = {
  id: string;
  sourceRemoved?: boolean;
  name: string;
  phase: string;
  size: number;
  loaded: number;
  processed: number;
  created: number;
  duplicates: number;
  errors: number;
  problems: string[];
  time: number;
};

export type TaskProgress = "open" | "working";
export type TaskState = TaskProgress | "review" | "closed";
export type TaskOutcome = "done" | "cancelled";
export type TaskBucket = "open" | "active" | "closed";
export type TaskDecision = { id: string; revision: number; accept: boolean };
export type TaskInput = { requestId: string } & (
  | { type: "open"; text?: string; sources?: string[]; status?: TaskProgress; users?: string[]; user?: string }
  | { type: "comment"; id: string; text: string; sources?: string[] }
  | { type: "attach"; id: string; sources: string[] }
  | { type: "status"; id: string; revision: number; status: TaskProgress }
  | { type: "claim" | "release" | "review" | "reopen" | "return" | "delete"; id: string; revision: number }
  | { type: "close"; id: string; revision: number; outcome?: TaskOutcome; decisions?: TaskDecision[] }
  | ({ type: "assign"; id: string; revision: number } & (
      | { users: string[] }
      | { agent: string }
      | { user: string | null }
    ))
);
export type TaskEntry = {
  id: string;
  actor: Actor;
  time: number;
  type: TaskInput["type"] | "change";
  status?: TaskProgress;
  outcome?: TaskOutcome;
  text?: string;
  sources?: string[];
  work?: WorkHeader;
  added?: Actor[];
  removed?: Actor[];
  /** Historical entries created before multiple assignees. */
  assignee?: Actor | null;
};
export type TaskSnapshot = {
  id: string;
  title: string;
  author: Actor;
  revision: number;
  updated: number;
  status: TaskState;
  resumeStatus?: TaskProgress;
  outcome?: TaskOutcome;
  deletedAt?: number;
  sources: string[];
  assignees?: Actor[];
  /** Legacy task snapshots, normalized on read. */
  assignee?: Actor;
  changes: WorkHeader[];
};
export type Task = TaskSnapshot & { number: number };
export type TaskDetail = { task: Task; entries: TaskEntry[]; canRelease: boolean; canDelete: boolean };
export type TaskList = {
  rows: (Task & { comments: number; description: string })[];
  count: number;
  counts: Record<TaskBucket, number>;
  authors: Actor[];
  assignees: Actor[];
};
