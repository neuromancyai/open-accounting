import { useState } from "react";
import { useOutletContext } from "react-router";
import {
  Alert, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, IconButton, Tooltip,
} from "@mui/material";
import Delete from "@mui/icons-material/DeleteOutlineRounded";
import type { Contact } from "@open-accounting/ontology";
import { actions, api, useAppDispatch } from "./state.js";
import { errorText } from "./messages.js";
import type { Context } from "./Workspace.js";
import { LoaderButton } from "./LoaderButton.js";

type Props = {
  contact: Contact;
  disabled?: boolean;
  dirty?: boolean;
  onDeleted?: () => void;
};

export function DeleteContact({ contact, disabled, dirty, onDeleted }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Tooltip title="Odstranit kontakt" arrow>
        <IconButton
          size="small"
          aria-label={`Odstranit kontakt ${contact.name}`}
          disabled={disabled}
          sx={{ "&:hover": { color: "error.main" } }}
          onClick={() => setOpen(true)}
        >
          <Delete fontSize="small" />
        </IconButton>
      </Tooltip>
      {open && (
        <Confirmation contact={contact} dirty={dirty} close={() => setOpen(false)} onDeleted={onDeleted} />
      )}
    </>
  );
}

function Confirmation({ contact, dirty, close, onDeleted }: Props & { close: () => void }) {
  const { scope } = useOutletContext<Context>();
  const dispatch = useAppDispatch();
  const [remove, { isLoading, error }] = api.useDeleteContactMutation();
  async function confirm() {
    const { data } = await remove({ scope, contactId: contact.id, revision: contact.revision ?? 1 });
    if (!data) return;
    onDeleted?.();
    dispatch(api.util.upsertQueryEntries([{ endpointName: "workspace", arg: scope, value: data }]));
    dispatch(actions.notify("Kontakt byl odstraněn."));
    close();
  }
  return (
    <Dialog open maxWidth="xs" onClose={isLoading ? undefined : close}>
      <DialogTitle>Odstranit kontakt?</DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ overflowWrap: "anywhere" }}>
          Odeberete kontakt „{contact.name}“ z adresáře. Údaje na existujících dokladech zůstanou beze změny.
          {dirty && " Neuložené změny se zahodí."}
        </DialogContentText>
        {error && <Alert severity="error" sx={{ mt: 2 }}>{errorText(error)}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button disabled={isLoading} onClick={close}>Zrušit</Button>
        <LoaderButton color="error" type="button" loading={isLoading} onClick={confirm}>Odstranit</LoaderButton>
      </DialogActions>
    </Dialog>
  );
}
