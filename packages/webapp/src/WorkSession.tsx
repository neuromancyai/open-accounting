import { createContext, useContext, useState, useMemo, type ReactNode } from "react";
import { Link } from "react-router";
import { Button, Alert, LinearProgress, Box } from "@mui/material";
import type { Workspace, WorkDetail } from "@open-accounting/cloud";
import type { WorkCommand } from "@open-accounting/ontology";
import { api, type Scope, useAppDispatch } from "./state.js";
import { subjectRoot } from "./paths.js";
import { errorText } from "./messages.js";

type Session = {
  id: string;
  detail?: WorkDetail;
  activate: (id: string) => void;
  stage: (command: WorkCommand, id?: string) => Promise<NonNullable<WorkDetail["projection"]>>;
};
const Work = createContext<Session | null>(null);
export function useWork() {
  const value = useContext(Work);
  if (!value) throw new Error("Missing work context");
  return value;
}
export function WorkSession({
  scope,
  workspace,
  children,
}: {
  scope: Scope;
  workspace: Workspace;
  children: (ws: Workspace) => ReactNode;
}) {
  const key = "work:" + scope.username + ":" + scope.company;
  const [id, set] = useState(() => {
    try {
      return sessionStorage.getItem(key) ?? "";
    } catch {
      return "";
    }
  });
  const { currentData: detail, error } = api.useWorkDetailQuery({ scope, id }, { skip: !id });
  const [update] = api.useUpdateWorkMutation({ selectFromResult: () => ({}) });
  const dispatch = useAppDispatch();
  const session = useMemo<Session>(
    () => ({
      id,
      detail,
      activate(next) {
        try {
          if (next) sessionStorage.setItem(key, next);
          else sessionStorage.removeItem(key);
        } catch {}
        set(next);
      },
      async stage(command, operationId = crypto.randomUUID()) {
        if (!id || !detail?.projection) throw { error: "stale-work" };
        const value = await update({
          scope,
          data: { type: "append", id, revision: detail.work.revision, operation: { id: operationId, command } },
        }).unwrap();
        if (!value.projection) throw { error: "stale-work" };
        dispatch(api.util.upsertQueryEntries([{ endpointName: "workDetail", arg: { scope, id }, value }]));
        return value.projection;
      },
    }),
    [key, scope, id, detail, update, dispatch],
  );
  if (id && !detail && !error) return <LinearProgress />;
  if (id && (!detail?.projection || workspace.role === "reader"))
    return (
      <Box sx={{ p: 3 }}>
        <Alert severity="warning">
          {error ? errorText(error) : "Rozpracovaná změna už není aktuální. Otevřete její poslední verzi."}
        </Alert>
        <Button
          component={Link}
          to={subjectRoot(scope.company) + "/task/changes/" + id}
          onClick={() => session.activate("")}
        >
          Zobrazit změnu
        </Button>
        <Button component={Link} to={subjectRoot(scope.company)} onClick={() => session.activate("")}>
          Zpět do přehledu
        </Button>
      </Box>
    );
  return <Work.Provider value={session}>{children(id ? detail!.projection!.workspace : workspace)}</Work.Provider>;
}
export function WorkBanner({ root }: { root: string }) {
  const { id, detail, activate } = useWork();
  if (!id) return null;
  return (
    <Box
      data-draft-banner
      sx={{
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 1,
        p: "8px 18px",
        bgcolor: "#fff5d8",
        color: "#794b0b",
        fontSize: 13,
        borderBottom: "1px solid #efdca5",
      }}
    >
      <b>Náhled · {detail?.work.title}</b>
      <span>Ukládáte do návrhu</span>
      <Button sx={{ ml: "auto" }} component={Link} to={root + "/task/changes/" + id}>
        Zkontrolovat změny ({detail?.work.count})
      </Button>
      <Button component={Link} to={root + "/task/changes/" + id} onClick={() => activate("")}>
        Odložit
      </Button>
    </Box>
  );
}
