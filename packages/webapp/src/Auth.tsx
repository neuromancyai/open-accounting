import { useEffect, useRef, useState } from "react";
import { Alert, Button, TextField } from "@mui/material";
import { useSnackbar } from "notistack";
import { Link, useBlocker, useLocation } from "react-router";
import ArrowBack from "@mui/icons-material/ArrowBack";
import { Brand, Footer } from "./Launcher.js";
import type { AuthMode as Mode } from "./paths.js";
import KeyIcon from "@mui/icons-material/KeyOutlined";
import type {
  AuthApi,
  AuthResult,
  Enrollment,
  RecoveryStatus,
  Security,
  Session,
  SignInAction,
} from "@open-accounting/cloud";
import { errorText } from "./messages.js";
import { authenticateWithPasskey, createPasskey, PasskeyFailure } from "./passkeys.js";
import { Launch, LaunchHeader } from "./Launcher.styles.js";
import { AccountMain, AccountPanel, AuthContent, AuthFields } from "./Auth.styles.js";

const signInErrorKey = "sign-in-incomplete";
const titles = {
  "sign-up": "Vytvořit účet",
  "sign-in": "Přihlásit se",
  recover: "Obnovit účet",
  security: "Zabezpečení účtu",
};

// Verification data and recovery codes stay outside Redux, storage and URLs.
async function request<K extends keyof AuthApi>(path: K, body: AuthApi[K][0]): Promise<AuthApi[K][1]> {
  const response = await fetch("/api/" + path, {
    method: body ? "POST" : "GET",
    headers: { "x-accounting": "1", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw data;
  return data;
}

export function Auth({ mode, done }: { mode: Mode; done: (s: Session) => void }) {
  const { enqueueSnackbar, closeSnackbar } = useSnackbar();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | PasskeyFailure>("");
  const email = useRef("");
  const { state } = useLocation();
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState<RecoveryStatus>();
  const [enroll, setEnroll] = useState<Enrollment>();
  const [issuedCodes, setIssuedCodes] = useState<{ session: Session; codes: string[] }>();
  const [security, setSecurity] = useState<Security>();
  const leaving = useRef(false);
  useEffect(() => {
    document.title = titles[mode] + " · Open Accounting";
    if (mode === "sign-in") return () => closeSnackbar(signInErrorKey);
  }, [mode, closeSnackbar]);
  const guard = useBlocker(() => !leaving.current && (busy || !!issuedCodes));
  useEffect(() => {
    if (guard.state === "blocked") guard.reset();
  }, [guard]);
  const complete = (session: Session) => {
    leaving.current = true;
    done(session);
  };
  useEffect(() => {
    if (mode === "security")
      request("security", undefined)
        .then(setSecurity)
        .catch((e) => setError(errorText(e)));
  }, [mode]);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await action();
    } catch (e) {
      if (mode === "sign-in" && e instanceof PasskeyFailure && e.incompleteVerification) {
        enqueueSnackbar(e.message, { key: signInErrorKey, variant: "error" });
      } else {
        setError(e instanceof PasskeyFailure ? e : errorText(e));
      }
    } finally {
      setBusy(false);
    }
  };
  const finish = ({ session, codes }: AuthResult) => {
    if (codes) setIssuedCodes({ session, codes });
    else complete(session);
  };
  const signIn = (action: SignInAction, target?: string) =>
    run(async () => {
      const { options } = await request("auth/sign-in/options", {
        action,
        target,
      });
      const response = await authenticateWithPasskey(options);
      const result = await request("auth/sign-in", response);
      if ("options" in result) setEnroll(result);
      else finish(result);
    });
  const enrollPasskey = (local = false) =>
    run(async () => {
      const response = await createPasskey(enroll!.options, local);
      // A browser failure leaves the ticket available. A submitted credential consumes it.
      try {
        finish(await request(mode === "sign-up" ? "auth/sign-up" : "auth/enroll", response));
      } catch (e) {
        setEnroll(undefined);
        setSent(false);
        if (typeof e === "object" && e && "error" in e && e.error === "verification-failed") {
          throw { error: "passkey-verification-failed" };
        }
        throw e;
      }
    });
  const resume = (complete = false) =>
    run(async () => {
      const result = await request("auth/resume", { complete });
      if ("options" in result) setEnroll(result);
      else setPending(result.recovery);
    });
  return (
    <Launch>
      <LaunchHeader>
        <Brand />
      </LaunchHeader>
      <AccountMain className="account-page">
        <AccountPanel variant="outlined">
          {!issuedCodes && mode !== "sign-in" && (
            <Button component={Link} data-action="close" to="/" startIcon={<ArrowBack />} disabled={busy}>
              {mode === "security" ? "Zpět" : "Úvod"}
            </Button>
          )}
          <h1 id="auth-title">{issuedCodes ? "Kódy pro obnovu" : enroll ? "Nový přístupový klíč" : titles[mode]}</h1>
          <AuthContent className="auth-content">
            {issuedCodes ? (
              <>
                <p>Uložte si kódy mimo toto zařízení. Každý platí jednou. Znovu je nezobrazíme.</p>
                <div className="codes">
                  {issuedCodes.codes.map((code) => (
                    <code key={code}>{code}</code>
                  ))}
                </div>
                <Button
                  onClick={() => {
                    const link = document.createElement("a");
                    link.href = URL.createObjectURL(new Blob([issuedCodes.codes.join("\n")], { type: "text/plain" }));
                    link.download = "open-accounting-obnova.txt";
                    link.click();
                    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
                  }}
                >
                  Uložit do souboru
                </Button>
                <Button variant="contained" data-action="saved" onClick={() => complete(issuedCodes.session)}>
                  Kódy mám uložené
                </Button>
              </>
            ) : enroll ? (
              <>
                <p>
                  Pro účet <b>{enroll.options.user.name}</b> nastavte ověření pomocí zařízení nebo bezpečnostního klíče.
                </p>
                <Button
                  variant="contained"
                  data-action="enroll"
                  disabled={busy}
                  startIcon={<KeyIcon />}
                  onClick={() => enrollPasskey()}
                >
                  {error instanceof PasskeyFailure ? "Zkusit znovu" : "Vytvořit přístupový klíč"}
                </Button>
                {error instanceof PasskeyFailure && (
                  <Button
                    data-action="enroll-local"
                    variant="outlined"
                    disabled={busy}
                    onClick={() => enrollPasskey(true)}
                  >
                    Uložit na tomto zařízení
                  </Button>
                )}
              </>
            ) : mode === "sign-in" ? (
              <>
                <p>Použijte přístupový klíč uložený v zařízení, telefonu nebo správci hesel</p>
                <Button
                  variant="contained"
                  data-action="sign-in-passkey"
                  disabled={busy}
                  startIcon={<KeyIcon />}
                  onClick={() => signIn("sign-in")}
                >
                  Přihlásit se klíčem
                </Button>
                <Button data-action="recover" disabled={busy} component={Link} to="/recover" state={state}>
                  Nemám přístup ke klíči
                </Button>
              </>
            ) : mode === "security" ? (
              <>
                {security?.pending && (
                  <Alert severity="warning">
                    Probíhá obnova účtu.
                    <Button data-action="cancel-recovery" onClick={() => signIn("cancel")} disabled={busy}>
                      Zrušit obnovu
                    </Button>
                  </Alert>
                )}
                <p>Každou změnu potvrďte stávajícím klíčem. Doporučujeme mít záložní klíč na jiném zařízení.</p>
                {security?.keys.map((k) => (
                  <div className="option" key={k.id}>
                    <KeyIcon />
                    Klíč · {new Date(k.created).toLocaleString("cs-CZ")}
                    {security.keys.length > 1 && (
                      <Button disabled={busy} color="error" onClick={() => signIn("remove", k.id)}>
                        Odebrat
                      </Button>
                    )}
                  </div>
                ))}
                <Button data-action="backup" variant="contained" disabled={busy} onClick={() => signIn("backup")}>
                  Přidat přístupový klíč
                </Button>
                <Button data-action="codes" disabled={busy} onClick={() => signIn("codes")}>
                  Nahradit kódy pro obnovu
                </Button>
                <small>Nové kódy zneplatní původní sadu a zruší probíhající obnovu.</small>
              </>
            ) : pending ? (
              <>
                <p>
                  Pokračujte v tomto prohlížeči od {new Date(pending.readyAt).toLocaleString("cs-CZ")} do{" "}
                  {new Date(pending.expires).toLocaleString("cs-CZ")}.
                </p>
                {pending.needsApproval && (
                  <Alert severity="info">
                    Jste vlastníkem subjektu. Obnovu musí po ověření vaší totožnosti schválit provozovatel.
                  </Alert>
                )}
                <Button variant="contained" disabled={busy} data-action="resume" onClick={() => resume(pending.ready)}>
                  {pending.ready ? "Nastavit nový klíč" : "Zkontrolovat stav"}
                </Button>
              </>
            ) : (
              <AuthFields
                onSubmit={(event) => {
                  event.preventDefault();
                  const fields = new FormData(event.currentTarget);
                  void run(async () => {
                    if (!sent) {
                      email.current = String(fields.get("email") ?? "").trim();
                      await request("auth/mail", { email: email.current, purpose: mode });
                      setSent(true);
                    } else {
                      const result = await request("auth/confirm", {
                        pin: String(fields.get("pin") ?? ""),
                        code: mode === "recover" ? String(fields.get("code") ?? "") : undefined,
                      });
                      if ("options" in result) setEnroll(result);
                      else setPending(result.recovery);
                    }
                  });
                }}
              >
                {!sent ? (
                  <>
                    <p>
                      {mode === "sign-up"
                        ? "Ověřte svůj e-mail a vytvořte si přístupový klíč. Subjekty přidáte po registraci."
                        : "Budete potřebovat e-mail a jeden uložený kód pro obnovu. Obnova trvá nejméně 24 hodin. Vlastníci jednotek potřebují i schválení provozovatele."}
                    </p>
                    <TextField
                      name="email"
                      label="E-mail"
                      type="email"
                      required
                      autoComplete="email"
                      autoFocus
                      defaultValue={email.current}
                    />
                    <Button variant="contained" type="submit" disabled={busy}>
                      Poslat ověřovací kód
                    </Button>
                    {mode === "recover" && (
                      <Button data-action="pending" disabled={busy} onClick={() => resume()}>
                        Pokračovat v zahájené obnově
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    <p>
                      Zadejte osmimístný kód ze zprávy pro <b>{email.current}</b>. Platí 10 minut.
                    </p>
                    {location.hostname === "localhost" && (
                      <small>Bez SMTP najdete kód v terminálu serveru Cloud.</small>
                    )}
                    <TextField
                      label="Ověřovací kód"
                      name="pin"
                      autoFocus
                      required
                      autoComplete="one-time-code"
                      slotProps={{ htmlInput: { pattern: "[0-9]{8}", inputMode: "numeric", maxLength: 8 } }}
                    />
                    {mode === "recover" && (
                      <TextField name="code" label="Jednorázový kód pro obnovu" required autoComplete="off" />
                    )}
                    <Button type="submit" variant="contained" disabled={busy}>
                      {mode === "recover" ? "Zahájit obnovu" : "Ověřit e-mail"}
                    </Button>
                    <Button
                      disabled={busy}
                      onClick={() => {
                        setSent(false);
                        setError("");
                      }}
                    >
                      Zadat e-mail znovu
                    </Button>
                  </>
                )}
              </AuthFields>
            )}
            {busy && mode !== "sign-in" && <small role="status">Čekám na ověření…</small>}
            {error && <Alert severity="error">{error instanceof PasskeyFailure ? error.message : error}</Alert>}
            {enroll && error instanceof PasskeyFailure && (
              <small>
                Pro uložení do telefonu zapněte Bluetooth na obou zařízeních a naskenujte nový QR kód. Pokud na iPhonu
                selže Chrome, zkuste ve Fotoaparátu naskenovat kód a vybrat aplikaci Hesla od Applu.
              </small>
            )}
          </AuthContent>
          {!issuedCodes && !enroll && mode !== "security" && (
            <div className="account-alt">
              {mode === "sign-in" ? (
                <>
                  Nemáte účet?{" "}
                  <Link to="/sign-up" state={state}>
                    Vytvořit účet
                  </Link>
                </>
              ) : (
                <>
                  {mode === "sign-up" ? "Už máte účet? " : ""}
                  <Link to="/sign-in" state={state}>
                    Přihlásit se
                  </Link>
                </>
              )}
            </div>
          )}
        </AccountPanel>
      </AccountMain>
      <Footer />
    </Launch>
  );
}
