import {
  createContext,
  lazy,
  memo,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Alert, Button, LinearProgress, Snackbar } from "@mui/material";
import { Link, Navigate, Outlet, useLocation } from "react-router";
import type { Session } from "@open-accounting/cloud";
import { actions, api, useAppDispatch, useAppSelector } from "./state.js";
import { Auth } from "./Auth.js";
import { Launcher } from "./Launcher.js";
import { errorText } from "./messages.js";
import { useAbsoluteNavigate } from "./navigation.js";
import { hasWorkspace, startPath, type AuthMode } from "./paths.js";

type Identity = { session: Session | null; change: (session: Session | null, to: string) => void };
const IdentityContext = createContext<Identity | null>(null);
export const useIdentity = () => useContext(IdentityContext)!;

const noticeSx = {
  pointerEvents: "none",
  "body:has([data-document-actions]) &": { bottom: "calc(100px + env(safe-area-inset-bottom))" },
} as const;

const Notices = memo(function Notices() {
  const message = useAppSelector((s) => s.view.notice);
  const dispatch = useAppDispatch();
  return (
    <Snackbar
      anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      sx={noticeSx}
      open={!!message}
      message={message}
      autoHideDuration={4500}
      onClose={() => dispatch(actions.notify(""))}
    />
  );
});

export function App() {
  const dispatch = useAppDispatch();
  const navigate = useAbsoluteNavigate();
  const channel = useRef<BroadcastChannel | null>(null);
  const [generation, setGeneration] = useState(0);
  const reset = useCallback(() => {
    dispatch(api.util.resetApiState());
    // resetApiState removes subscriptions too. Attach a fresh session reader even if
    // the next identity is immediately available in the cache.
    setGeneration((n) => n + 1);
    dispatch(actions.notify(""));
  }, [dispatch]);
  useEffect(() => {
    const changes = new BroadcastChannel("open-accounting-session");
    channel.current = changes;
    changes.onmessage = () => {
      reset();
      void navigate("/", { replace: true, flushSync: true });
    };
    return () => {
      changes.close();
      channel.current = null;
    };
  }, [reset, navigate]);

  const change = useCallback(
    (next: Session | null, to: string) => {
      reset();
      dispatch(api.util.upsertQueryEntries([{ endpointName: "session", arg: undefined, value: next }]));
      channel.current?.postMessage("changed");
      // Commit the route alongside the cache update so the old guard cannot override a sign-out.
      void navigate(to, { replace: true, flushSync: true });
    },
    [dispatch, reset, navigate],
  );
  return <SessionBoundary key={generation} change={change} />;
}

function SessionBoundary({ change }: { change: Identity["change"] }) {
  const { session, error, refetch } = api.useSessionQuery(undefined, {
    refetchOnFocus: true,
    selectFromResult: ({ currentData, error }) => ({ session: currentData, error }),
  });
  const identity = useMemo(() => ({ session: session ?? null, change }), [session, change]);
  if (error)
    return (
      <Alert severity="error" action={<Button onClick={refetch}>Obnovit</Button>}>
        {errorText(error)}
      </Alert>
    );
  if (session === undefined) return <LinearProgress />;
  return (
    <IdentityContext.Provider value={identity}>
      <Outlet />
      <Notices />
    </IdentityContext.Provider>
  );
}

export function useSignOut() {
  const { change } = useIdentity();
  const dispatch = useAppDispatch();
  const [logout] = api.useLogoutMutation({ selectFromResult: () => ({}) });
  return useCallback(async () => {
    try {
      await logout().unwrap();
      change(null, "/");
    } catch (e) {
      dispatch(actions.notify(errorText(e)));
    }
  }, [logout, change, dispatch]);
}

function SignInRedirect() {
  const { pathname, search, hash } = useLocation();
  return <Navigate to="/sign-in" replace state={{ from: pathname + search + hash }} />;
}

export function Protected() {
  return useIdentity().session ? <Outlet /> : <SignInRedirect />;
}

export function Ready() {
  const { session } = useIdentity();
  return hasWorkspace(session) ? <Outlet /> : <Navigate replace to="/" />;
}

const Setup = lazy(async () => ({ default: (await import("./Setup.js")).Setup }));

export function SetupPage() {
  return (
    <Suspense fallback={<LinearProgress />}>
      <Setup />
    </Suspense>
  );
}

export function Home() {
  const { session } = useIdentity();
  if (!session) return <Launcher />;
  if (!hasWorkspace(session)) return <SetupPage />;
  return <Navigate to={startPath(session)} replace />;
}

export function Account({ mode }: { mode: AuthMode }) {
  const { session, change } = useIdentity();
  const [alreadySignedIn] = useState(!!session);
  const { state } = useLocation();
  if (mode !== "security" && alreadySignedIn && session) return <Navigate to={startPath(session)} replace />;
  const target =
    typeof state?.from === "string" && /^\/(?:subjects\/[^/]+(?:\/|$)|security$)/.test(state.from)
      ? state.from
      : undefined;
  return <Auth key={mode} mode={mode} done={(next) => change(next, startPath(next, target))} />;
}

export function Missing({ message = "Stránka nebyla nalezena.", to = "/" }: { message?: string; to?: string }) {
  return (
    <Alert
      severity="warning"
      action={
        <Button component={Link} to={to} replace>
          Zpět
        </Button>
      }
    >
      {message}
    </Alert>
  );
}
