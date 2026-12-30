import { Button, Dialog, DialogTitle, DialogContent, DialogActions } from "@mui/material";
import { useOutletContext } from "react-router";
import type { EconomicSubject } from "@open-accounting/ontology";
import type { Context } from "./Workspace.js";
import { ContactSearch } from "./ContactSearch.js";

type Props = {
  initial?: string;
  close: () => void;
  select: (subject: EconomicSubject) => void;
};

export function ContactDialog({ initial, close, select }: Props) {
  const { scope } = useOutletContext<Context>();
  return (
    <Dialog open fullWidth maxWidth="sm" onClose={close} aria-labelledby="contact-title">
      <DialogTitle id="contact-title">Nový kontakt</DialogTitle>
      <DialogContent onChange={(event) => event.stopPropagation()}>
        <div style={{ paddingTop: 8 }}>
          <ContactSearch scope={scope} initial={initial} onSelect={select} />
        </div>
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>Zrušit</Button>
      </DialogActions>
    </Dialog>
  );
}
