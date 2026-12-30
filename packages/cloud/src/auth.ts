import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import {
  generateRegistrationOptions,
  generateAuthenticationOptions,
  getDefaultSupportedAlgorithmIDs,
  verifyRegistrationResponse,
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { COSEALG } from "@simplewebauthn/server/helpers";
import {
  Code,
  Key,
  AuthSession,
  Membership,
  Recovery,
  Ticket,
  User,
  check,
  HttpError,
  lock,
  session,
  type EM,
  type Account,
} from "./db.js";
import type { MailPurpose, RecoveryStatus, Security, SignInAction } from "./api.js";
import type { SendMail } from "./mail.js";

export const minute = 60_000,
  hour = 60 * minute,
  lifetime = 8 * hour;
const bytes = () => randomBytes(32).toString("hex");
export const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const handle = (id: string) => Buffer.from(id, "hex");
// Offer the broadly supported passkey profile first while retaining the library's other options.
// https://web.dev/articles/passkey-registration
const supportedAlgorithmIDs = [
  COSEALG.ES256,
  ...getDefaultSupportedAlgorithmIDs().filter((id) => id !== COSEALG.ES256),
];
const fail = "verification-failed";
export function emailAddress(value: string) {
  check(
    typeof value === "string" &&
      value.length <= 254 &&
      /^[a-z\d.!#$%&'*+/=?^_{}|~-]+@[a-z\d.-]+\.[a-z]{2,63}$/i.test(value.trim()),
    400,
    "invalid-email",
  );
  return value.trim().toLowerCase();
}

export async function identify(em: EM, token: string, expected?: string | null) {
  const now = Date.now();
  const activeSession = await em.findOne(AuthSession, {
    id: digest(token),
    expires: { $gt: now },
    activeUntil: { $gt: now },
  });
  check(activeSession, 401, "sign-in-required");
  const user = await em.findOneOrFail(User, { id: activeSession.user });
  check(expected == null || expected === user.email, 403, "identity-changed");
  if (activeSession.activeUntil < now + 25 * minute)
    await em.nativeUpdate(AuthSession, { id: activeSession.id }, { activeUntil: now + 30 * minute });
  return user;
}
async function rotate(em: EM, account: Account, previous: string) {
  const token = bytes(),
    now = Date.now();
  await em.nativeDelete(AuthSession, {
    $or: [{ id: digest(previous) }, { expires: { $lte: now } }, { activeUntil: { $lte: now } }],
  });
  em.create(AuthSession, {
    id: digest(token),
    user: account.id,
    expires: now + lifetime,
    activeUntil: now + 30 * minute,
  });
  return token;
}
async function codes(em: EM, account: Account) {
  await em.nativeDelete(Code, { user: account.id });
  return Array.from({ length: 8 }, () => {
    const raw = randomBytes(16).toString("hex");
    em.create(Code, { id: digest(raw), user: account.id });
    return raw.match(/.{8}/g)!.join("-");
  });
}
async function ticket(
  em: EM,
  purpose: string,
  challenge: string,
  owner = "",
  email = "",
  binding = "",
  secret = bytes(),
) {
  await em.nativeDelete(Ticket, { expires: { $lte: Date.now() } });
  em.create(Ticket, {
    id: digest(secret),
    purpose,
    challenge,
    owner,
    email,
    binding,
    attempts: 0,
    expires: Date.now() + 10 * minute,
  });
  await em.flush();
  return secret;
}
// The ticket cookie binds a single short-lived operation to the browser. Consume before WebAuthn verification.
async function take(em: EM, token: string, allowed: string[], pin?: string) {
  const found = await em.transactional(async (tx) => {
    const row = await tx.findOne(Ticket, { id: digest(token) }, lock);
    if (!row || row.expires <= Date.now() || !allowed.includes(row.purpose)) return null;
    if (
      row.purpose.startsWith("mail-") &&
      !timingSafeEqual(Buffer.from(row.challenge), Buffer.from(digest(token + ":" + pin)))
    ) {
      if (++row.attempts >= 5) tx.remove(row);
      return null;
    }
    tx.remove(row);
    return { ...row };
  });
  check(found, 400, fail);
  return found;
}
async function pending(em: EM, token: string) {
  const r = await em.findOne(Recovery, { id: digest(token), expires: { $gt: Date.now() } });
  check(r, 400, "recovery-expired");
  const needsApproval = !r.approved && (await em.count(Membership, { user: r.user, role: "owner" })) > 0;
  const status: RecoveryStatus = {
    readyAt: r.readyAt,
    expires: r.expires,
    needsApproval,
    ready: !needsApproval && r.readyAt <= Date.now(),
  };
  return { r, status };
}
export type Browser = { step: string; recovery: string; session: string };
export type Cookies = Record<keyof Browser, (value: string) => void>;
const signInActions: SignInAction[] = ["sign-in", "backup", "codes", "cancel", "remove"];
type Creation = "sign-up" | "restore" | "add";

export class Auth {
  readonly rpID: string;
  constructor(
    readonly origin: string,
    readonly send: SendMail,
    readonly onLogin: () => void,
  ) {
    this.rpID = new URL(origin).hostname;
  }

  async mail(em: EM, out: Cookies, input: { email: string; purpose: MailPurpose }) {
    const email = emailAddress(input.email);
    check(input.purpose === "sign-up" || input.purpose === "recover", 400, fail);
    const signUp = input.purpose === "sign-up";
    const user = await em.findOne(User, { email });
    const secret = bytes(),
      pin = String(randomInt(100_000_000)).padStart(8, "0");
    const eligible = signUp ? !user : !!user;
    await ticket(
      em,
      "mail-" + input.purpose,
      digest(secret + ":" + (eligible ? pin : bytes())),
      user?.id ?? "",
      email,
      "",
      secret,
    );
    const title = signUp ? "Registrace" : "Obnova účtu";
    const body = eligible
      ? "Ověřovací kód " +
        pin +
        " platí 10 minut. Zadejte ho pouze na " +
        this.origin +
        " v prohlížeči, kde jste žádost vytvořili."
      : "Tuto žádost nelze dokončit. Ověřte, zda jste použili správný účet a způsob přihlášení.";
    try {
      await this.send(email, "Open Accounting · " + title, body);
    } catch {
      throw new HttpError(503, "mail-failed");
    }
    out.step(secret);
    return { sent: true };
  }

  private async enrollment(em: EM, out: Cookies, purpose: Creation, id: string, email: string, binding = "") {
    const keys = await em.find(Key, { user: id });
    const options = await generateRegistrationOptions({
      rpName: "Open Accounting",
      rpID: this.rpID,
      userID: handle(id),
      userName: email,
      userDisplayName: email,
      supportedAlgorithmIDs,
      attestationType: "none",
      timeout: 120_000,
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      excludeCredentials: purpose === "restore" ? [] : keys.map((k) => ({ id: k.credential })),
    });
    out.step(await ticket(em, purpose, options.challenge, id, email, binding));
    return { options };
  }

  async confirm(em: EM, b: Browser, out: Cookies, input: { pin: string; code?: string }) {
    const v = await take(em, b.step, ["mail-sign-up", "mail-recover"], input.pin);
    if (v.purpose === "mail-sign-up") {
      check(!(await em.count(User, { email: v.email })), 400, fail);
      return this.enrollment(em, out, "sign-up", bytes(), v.email);
    }
    const raw = typeof input.code === "string" ? input.code.toLowerCase().replace(/[-\s]/g, "") : "";
    check(/^[0-9a-f]{32}$/.test(raw), 400, fail);
    const recovery = bytes(),
      now = Date.now();
    await em.transactional(async (tx) => {
      const account = await tx.findOne(User, { id: v.owner }, lock);
      check(account, 400, fail);
      const code = await tx.findOne(Code, { id: digest(raw), user: v.owner }, lock);
      check(code, 400, fail);
      await tx.nativeDelete(Recovery, { user: v.owner, expires: { $lte: now } });
      check(!(await tx.count(Recovery, { user: v.owner })), 409, "recovery-pending");
      tx.remove(code);
      tx.create(Recovery, {
        id: digest(recovery),
        user: v.owner,
        readyAt: now + 24 * hour,
        expires: now + 72 * hour,
        approved: false,
      });
      await this.send(
        v.email,
        "Open Accounting · Obnova zahájena",
        "Pokud jste o obnovu nepožádali, přihlaste se původním klíčem a zrušte ji v zabezpečení účtu. " + this.origin,
      );
    });
    out.recovery(recovery);
    return { recovery: (await pending(em, recovery)).status };
  }

  async resume(em: EM, b: Browser, out: Cookies, complete: boolean) {
    const { r, status } = await pending(em, b.recovery);
    if (!complete) return { recovery: status };
    check(status.ready, 403, "recovery-pending");
    const user = await em.findOneOrFail(User, { id: r.user });
    return this.enrollment(em, out, "restore", user.id, user.email, r.id);
  }

  signUp(em: EM, b: Browser, out: Cookies, response: RegistrationResponseJSON) {
    return this.savePasskey(em, b, out, response, ["sign-up"]);
  }

  enroll(em: EM, b: Browser, out: Cookies, response: RegistrationResponseJSON) {
    return this.savePasskey(em, b, out, response, ["restore", "add"]);
  }

  private async savePasskey(em: EM, b: Browser, out: Cookies, response: RegistrationResponseJSON, allowed: Creation[]) {
    const v = await take(em, b.step, allowed);
    const verification = await verifyRegistrationResponse({
      response,
      supportedAlgorithmIDs,
      expectedChallenge: v.challenge,
      expectedOrigin: this.origin,
      expectedRPID: this.rpID,
      requireUserVerification: true,
      requireUserPresence: true,
    }).catch(() => null);
    check(verification?.verified && verification.registrationInfo.userVerified, 400, fail);
    const { credential } = verification.registrationInfo;
    const result = await em.transactional(async (tx) => {
      const account =
        v.purpose === "sign-up"
          ? tx.create(User, { id: v.owner, email: v.email, created: Date.now() })
          : await tx.findOne(User, { id: v.owner }, lock);
      check(account, 400, fail);
      check(!(await tx.count(Key, { id: digest(credential.id) })), 409, "key-exists");
      if (v.purpose === "add") {
        check(v.binding === digest(b.session) && (await identify(tx, b.session)).id === account.id, 403, fail);
      } else if (v.purpose === "restore") {
        const { r, status } = await pending(tx, b.recovery);
        check(status.ready && r.user === account.id && v.binding === r.id, 403, fail);
        tx.remove(r);
        await tx.nativeDelete(Key, { user: account.id });
        await tx.nativeDelete(AuthSession, { user: account.id });
      }
      tx.create(Key, {
        id: digest(credential.id),
        user: account.id,
        credential: credential.id,
        publicKey: Buffer.from(credential.publicKey).toString("base64url"),
        counter: credential.counter,
        created: Date.now(),
      });
      const replacements = v.purpose === "add" ? undefined : await codes(tx, account);
      if (v.purpose !== "add") account.lastLoginAt = Date.now();
      const token = await rotate(tx, account, b.session);
      if (v.purpose !== "sign-up")
        await this.send(
          account.email,
          "Open Accounting · Přístupové klíče",
          v.purpose === "restore"
            ? "Účet byl obnoven. Původní klíče, relace a kódy již neplatí."
            : "Byl přidán přístupový klíč.",
        );
      return { token, session: await session(tx, account), codes: replacements };
    });
    if (v.purpose !== "add") this.onLogin();
    out.session(result.token);
    if (v.purpose === "restore") out.recovery("");
    return { session: result.session, codes: result.codes };
  }

  async security(em: EM, b: Browser): Promise<Security> {
    const user = await identify(em, b.session);
    const keys = await em.find(Key, { user: user.id }, { orderBy: { created: "asc" } });
    return {
      keys: keys.map(({ id, created }) => ({ id, created })),
      pending: !!(await em.count(Recovery, { user: user.id, expires: { $gt: Date.now() } })),
    };
  }

  async signInOptions(em: EM, b: Browser, out: Cookies, input: { action: SignInAction; target?: string }) {
    const { action, target } = input;
    check(signInActions.includes(action), 400, fail);
    const account = action === "sign-in" ? null : await identify(em, b.session);
    const keys = account ? await em.find(Key, { user: account.id }) : [];
    if (action === "remove") check(keys.length > 1 && keys.some((k) => k.id === target), 400, "last-key");
    const options = await generateAuthenticationOptions({
      rpID: this.rpID,
      userVerification: "required",
      timeout: 120_000,
      allowCredentials: account
        ? keys.filter((k) => action !== "remove" || k.id !== target).map((k) => ({ id: k.credential }))
        : undefined,
    });
    const binding = account
      ? JSON.stringify({ session: digest(b.session), targetKey: action === "remove" ? target : undefined })
      : "";
    out.step(await ticket(em, action, options.challenge, account?.id ?? "", "", binding));
    return { options };
  }

  async signIn(em: EM, b: Browser, out: Cookies, response: AuthenticationResponseJSON) {
    const v = await take(em, b.step, signInActions);
    const binding: { session?: string; targetKey?: string } = v.binding ? JSON.parse(v.binding) : {};
    check(typeof response?.id === "string", 400, fail);
    const done = await em.transactional(async (tx) => {
      const record = await tx.findOne(Key, { id: digest(response.id) });
      check(record, 400, fail);
      const account = await tx.findOneOrFail(User, { id: record.user }, lock);
      const key = await tx.findOne(Key, { id: record.id }, { ...lock, refresh: true });
      check(key && key.credential === response.id && key.user === account.id, 400, fail);
      if (v.purpose !== "sign-in") {
        check(
          v.owner === account.id &&
            digest(b.session) === binding.session &&
            (await identify(tx, b.session)).id === account.id,
          403,
          fail,
        );
      }
      const userHandle = response.response?.userHandle;
      check(
        (!userHandle && v.purpose !== "sign-in") || userHandle === handle(account.id).toString("base64url"),
        400,
        fail,
      );
      const validation = await verifyAuthenticationResponse({
        response,
        expectedChallenge: v.challenge,
        expectedOrigin: this.origin,
        expectedRPID: this.rpID,
        requireUserVerification: true,
        credential: { id: key.credential, publicKey: Buffer.from(key.publicKey, "base64url"), counter: key.counter },
      }).catch(() => null);
      check(validation?.verified && validation.authenticationInfo.userVerified, 400, fail);
      key.counter = validation.authenticationInfo.newCounter;
      if (v.purpose === "backup") return { account };
      if (v.purpose === "remove") {
        const { targetKey } = binding;
        check(
          targetKey && key.id !== targetKey && (await tx.nativeDelete(Key, { id: targetKey, user: account.id })) === 1,
          400,
          "last-key",
        );
        await tx.nativeDelete(AuthSession, { user: account.id });
      }
      if (v.purpose === "cancel" || v.purpose === "codes") await tx.nativeDelete(Recovery, { user: account.id });
      const replacements = v.purpose === "codes" ? await codes(tx, account) : undefined;
      if (v.purpose === "sign-in") account.lastLoginAt = Date.now();
      const token = await rotate(tx, account, b.session);
      if (v.purpose !== "sign-in")
        await this.send(
          account.email,
          "Open Accounting · Zabezpečení účtu",
          v.purpose === "codes"
            ? "Kódy pro obnovu byly nahrazeny."
            : v.purpose === "cancel"
              ? "Obnova byla zrušena."
              : "Přístupový klíč byl odstraněn.",
        );
      return { token, session: await session(tx, account), codes: replacements };
    });
    if (done.account) return this.enrollment(em, out, "add", done.account.id, done.account.email, digest(b.session));
    if (v.purpose === "sign-in") this.onLogin();
    out.session(done.token);
    if (v.purpose === "cancel" || v.purpose === "codes") out.recovery("");
    return { session: done.session, codes: done.codes };
  }
}
