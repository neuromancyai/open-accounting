import { useState } from "react";
import { Link, useLocation, useOutletContext } from "react-router";
import {
  Alert, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, IconButton, Stack, Tooltip,
} from "@mui/material";
import Edit from "@mui/icons-material/EditOutlined";
import Correct from "@mui/icons-material/DifferenceOutlined";
import Cancel from "@mui/icons-material/BlockRounded";
import Delete from "@mui/icons-material/DeleteOutlineRounded";
import type { Invoice, ReceivedInvoice } from "@open-accounting/ontology";
import type { Context } from "./Workspace.js";
import { InvoicePreview } from "./InvoicePreview.js";
import { LoaderButton } from "./LoaderButton.js";
import { useWork } from "./WorkSession.js";
import { useAbsoluteNavigate } from "./navigation.js";
import { agendaPath, documentPath } from "./paths.js";
import { actions, api, useAppDispatch } from "./state.js";
import { errorText } from "./messages.js";

type OrdinaryInvoice = Invoice | ReceivedInvoice;

export function InvoiceActions({ invoice, root, write }: { invoice: OrdinaryInvoice; root: string; write: boolean }) {
  const session = useWork();
  const editable = write && !session.id;
  const page = "buyer" in invoice ? "invoice" : "purchase";
  if (!editable && page === "purchase") return null;
  return (
    <Stack direction="row" role="group" aria-label="Akce faktury" spacing={0.25}>
      {"buyer" in invoice && <InvoicePreview invoice={invoice} />}
      {editable && (
        <>
          <Tooltip title="Upravit fakturu" arrow>
            <IconButton
              size="small"
              data-action="edit-invoice"
              aria-label="Upravit fakturu"
              component={Link}
              to={documentPath(root, page, invoice.id) + "/edit"}
              state={{ overlay: true }}
            >
              <Edit fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Opravit · Opravný doklad zatím není k dispozici" arrow>
            <span>
              <IconButton size="small" aria-label="Opravit" disabled><Correct fontSize="small" /></IconButton>
            </span>
          </Tooltip>
          <Tooltip title="Storno zatím není k dispozici" arrow>
            <span>
              <IconButton size="small" aria-label="Storno" disabled><Cancel fontSize="small" /></IconButton>
            </span>
          </Tooltip>
          <DeleteInvoice invoice={invoice} active />
        </>
      )}
    </Stack>
  );
}

export function DeleteInvoice({ invoice, active }: { invoice: OrdinaryInvoice; active: boolean }) {
  // Keep the revision the user saw when opening the dialog, even if the workspace refreshes.
  const [target, setTarget] = useState<OrdinaryInvoice>();
  return (
    <>
      <Tooltip title="Odstranit fakturu" arrow>
        <IconButton
          size="small"
          data-action="delete-invoice"
          aria-label={"Odstranit fakturu " + invoice.number}
          sx={{ "&:hover": { color: "error.main" } }}
          onClick={() => setTarget(invoice)}
        >
          <Delete fontSize="small" />
        </IconButton>
      </Tooltip>
      {target && <Confirmation invoice={target} active={active} close={() => setTarget(undefined)} />}
    </>
  );
}

function Confirmation({ invoice, active, close }: { invoice: OrdinaryInvoice; active: boolean; close: () => void }) {
  const { scope, root } = useOutletContext<Context>();
  const { search } = useLocation();
  const navigate = useAbsoluteNavigate();
  const dispatch = useAppDispatch();
  const [remove, { isLoading, error }] = api.useChangeInvoiceMutation();
  const issued = "buyer" in invoice;
  async function confirm() {
    const { data } = await remove({
      scope, data: { type: "delete", id: invoice.id, revision: invoice.revision ?? 1 },
    });
    if (!data) return;
    if (active) {
      const filters = new URLSearchParams(search);
      filters.delete("record");
      void navigate({ pathname: agendaPath(root, issued ? "invoice" : "purchase"), search: filters.toString() }, { replace: true });
    }
    dispatch(api.util.upsertQueryEntries([{ endpointName: "workspace", arg: scope, value: data }]));
    dispatch(actions.notify("Faktura byla odstraněna."));
    close();
  }
  return (
    <Dialog open maxWidth="xs" onClose={isLoading ? undefined : close} aria-labelledby="delete-invoice-title">
      <DialogTitle id="delete-invoice-title">Odstranit fakturu?</DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ overflowWrap: "anywhere" }}>
          Faktura „{invoice.number}“ zmizí z evidence{issued && " včetně zápisů v účetním deníku"}. V historii zůstane zachovaná.
        </DialogContentText>
        <Alert severity="warning" sx={{ mt: 2 }}>
          Odstraňujte pouze testovací nebo omylem zadané faktury.
          {issued && " Pokud už fakturu dostal odběratel, zvažte storno nebo opravný doklad."}
        </Alert>
        {error && <Alert severity="error" sx={{ mt: 2 }}>{errorText(error)}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button disabled={isLoading} onClick={close}>Zrušit</Button>
        <LoaderButton color="error" type="button" loading={isLoading} onClick={confirm}>Odstranit</LoaderButton>
      </DialogActions>
    </Dialog>
  );
}
