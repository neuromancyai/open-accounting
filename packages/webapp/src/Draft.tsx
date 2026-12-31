import { useWork } from "./WorkSession.js";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, Dialog, DialogTitle, DialogActions } from "@mui/material";
import { useBlocker, useNavigate } from "react-router";
import type { Command, Invoice, ReceivedInvoice } from "@open-accounting/ontology";
import type { Workspace } from "@open-accounting/cloud";
import { actions, api, useAppDispatch, type Scope } from "./state.js";
import { errorText } from "./messages.js";
import { toUpload } from "./DocumentFiles.js";

export function useDraft(
  scope: Scope,
  read: (form: FormData) => Command,
  destination: (workspace: Workspace, command: Command) => string,
  file?: File,
  source?: { supplyId: string } | { evidenceId: string },
  previewBeforeIssue = false,
  editing?: Invoice | ReceivedInvoice,
) {
  const session = useWork();
  const [send] = api.useCommandMutation({ selectFromResult: () => ({}) });
  const [changeInvoice] = api.useChangeInvoiceMutation({ selectFromResult: () => ({}) });
  const [busy, work] = useState(false);
  const [error, report] = useState("");
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [dirty, setDirty] = useState(false);
  const completed = useRef(false);
  const blocker = useBlocker(() => !completed.current && dirty);
  const form = useRef<HTMLFormElement>(null);
  const retry = useRef<{ key: string; file?: File; id: string }>(undefined);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (!completed.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const edit = () => {
    setDirty(true);
    report("");
  };
  const sending = useRef(false);
  const commit = async (command: Command, handleValidation?: (reason: unknown) => boolean) => {
    if (sending.current || completed.current) return;
    sending.current = true;
    work(true);
    report("");
    try {
      const key = JSON.stringify({ command, ...source });
      if (retry.current?.key !== key || retry.current.file !== file)
        retry.current = { key, file, id: crypto.randomUUID() };
      if (session.id && file) throw { error: "work-file" };
      let ws: Workspace;
      if (editing) {
        if (session.id || (command.type !== "issue" && command.type !== "receive")) throw { error: "invalid-request" };
        ws = await changeInvoice({
          scope, data: { type: "update", id: editing.id, revision: editing.revision ?? 1, command },
        }).unwrap();
      } else ws = session.id
        ? (await session.stage({ ...command, ...source }, retry.current.id)).workspace
        : await send({
            scope,
            data: { command, ...source, requestId: retry.current.id, pdf: file ? await toUpload(file) : undefined },
          }).unwrap();
      const target = destination(ws, command);
      completed.current = true;
      if (!session.id) dispatch(api.util.upsertQueryEntries([{ endpointName: "workspace", arg: scope, value: ws }]));
      void navigate(target, { replace: true });
      dispatch(
        actions.notify(
          editing
            ? "Změny faktury byly uloženy."
            : session.id
            ? "Změna je součástí návrhu"
            : command.type === "settle"
              ? "Úhrada byla uložena."
              : command.type === "document" && command.data.kind !== "final"
                ? "Doklad byl uložen."
                : command.type === "issue" ? "Faktura byla vystavena." : "Faktura byla uložena.",
        ),
      );
    } catch (e) {
      if (e && typeof e === "object" && "status" in e && (e.status === 401 || e.status === 403))
        dispatch(api.util.invalidateTags(["Session", "Workspace"]));
      if (!handleValidation?.(e)) report(errorText(e));
    } finally {
      sending.current = false;
      work(false);
    }
  };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (previewBeforeIssue) return;
    try {
      return commit(read(new FormData(e.currentTarget)));
    } catch (e) {
      report(errorText(e));
    }
  };
  const resume = () => blocker.reset?.();
  const prompt = (
    <Dialog open={blocker.state === "blocked"} onClose={resume}>
      <DialogTitle>{previewBeforeIssue ? "Zahodit rozpracovanou fakturu?" : "Uložit změny?"}</DialogTitle>
      <DialogActions>
        <Button data-action="continue" onClick={resume}>
          Pokračovat v úpravách
        </Button>
        <Button data-action="discard" color="error" disabled={busy} onClick={() => blocker.proceed?.()}>
          Zahodit
        </Button>
        {!previewBeforeIssue && <Button
          data-action="save-draft"
          variant="contained"
          disabled={busy}
          onClick={() => {
            resume();
            form.current?.requestSubmit();
          }}
        >
          Uložit
        </Button>}
      </DialogActions>
    </Dialog>
  );
  return { busy, error, form, submit, prompt, edit, commit, report };
}
