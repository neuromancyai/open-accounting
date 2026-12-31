import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton } from "@mui/material";
import Close from "@mui/icons-material/Close";
import type { Receivable } from "@open-accounting/ontology";
import type { Session } from "@open-accounting/cloud";
import type { Scope } from "./state.js";
import { Link, useOutletContext } from "react-router";
import type { Context } from "./Workspace.js";
import { documentPath, subjectRoot } from "./paths.js";
import { Calculator, decimal, PaymentFields, value } from "./Forms.js";
import { useDraft } from "./Draft.js";
import { styled } from "@mui/material/styles";
const DialogForm = styled("form")({
  "& .option": { display: "flex", alignItems: "center", gap: 12, justifyContent: "space-between", fontSize: 14 },
  display: "flex",
  flexDirection: "column",
  minHeight: 0,
  "& .MuiDialogTitle-root": {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    fontSize: 19,
    fontWeight: 650,
    padding: "12px 16px 12px 24px",
  },
  "& .MuiDialogActions-root": { padding: "16px 24px" },
  "& .form-content": { display: "flex", flexDirection: "column", gap: 18, padding: "25px 24px" },
  "& .form-content > *": { flex: "none" },
  "& .MuiInputBase-root": { fontSize: 14 },
  "@media (max-width: 720px)": { "& .form-content": { padding: "18px 14px" } },
});

const titles = { switch: "Moje subjekty", calc: "Kalkulačka DPH", pay: "Přidat úhradu" };
type Props = {
  mode: keyof typeof titles;
  session: Session | null;
  scope: Scope;
  current?: Receivable;
  close: () => void;
  date: string;
};
export function Dialogs(props: Props) {
  if (props.mode === "pay" && props.current) return <PaymentDialog {...props} current={props.current} />;
  return <ToolDialog {...props} />;
}
function PaymentDialog(props: Props & { current: Receivable }) {
  const { scope, current } = props;
  const { workspace: { documents: { postingDefaults } } } = useOutletContext<Context>();
  const draft = useDraft(
    scope,
    (f) => ({
      type: "settle",
      data: {
        invoiceId: current.invoice.id,
        postingDefaultsRevision: postingDefaults.revision,
        reference: value(f, "reference"),
        bankAccountId: value(f, "bankAccountId") || undefined,
        amount: decimal(value(f, "amount")),
        creditedOn: value(f, "creditedOn"),
        statementOn: value(f, "statementOn") || undefined,
      },
    }),
    () => documentPath(subjectRoot(scope.company), "invoice", current.invoice.id),
  );
  return <ToolDialog {...props} draft={draft} />;
}
function ToolDialog({
  scope,
  current,
  session,
  mode,
  close: dismiss,
  date,
  draft,
}: Props & { draft?: ReturnType<typeof useDraft> }) {
  const { busy, form, submit, edit, error, prompt } = draft ?? {};
  const close = () => {
    if (!busy) dismiss();
  };
  return (
    <>
      <Dialog open onClose={close} maxWidth="xs" aria-labelledby="modal-title">
        <DialogForm
          ref={form}
          onSubmit={mode === "pay" ? submit : (e) => e.preventDefault()}
          onChange={mode === "pay" ? edit : undefined}
        >
          <DialogTitle id="modal-title">
            {titles[mode]}
            <IconButton aria-label="Zavřít" disabled={busy} data-action="close" onClick={close}>
              <Close />
            </IconButton>
          </DialogTitle>
          <DialogContent dividers className="form-content">
            {mode === "switch" &&
              (session ? (
                <>
                  {session.companies.map((c) => (
                    <Button
                      className="option"
                      key={c.id}
                      data-company={c.id}
                      variant={scope?.company === c.id ? "contained" : "outlined"}
                      component={Link}
                      to={subjectRoot(c.id)}
                      onClick={dismiss}
                    >
                      {c.name}
                      <span>{c.kind === "osvc" ? "OSVČ" : "Firma"}</span>
                    </Button>
                  ))}
                  <Button data-action="company" component={Link} to="/subjects/new" onClick={dismiss}>
                    + Přidat subjekt
                  </Button>
                </>
              ) : (
                <Button component={Link} to="/sign-in">
                  Přihlásit se
                </Button>
              ))}

            {mode === "calc" && <Calculator date={date} />}
            {mode === "pay" && current && <PaymentFields row={current} date={date} />}
            {error && <Alert severity="error">{error}</Alert>}
          </DialogContent>
          {mode === "pay" && (
            <DialogActions>
              <Button color="inherit" disabled={busy} onClick={close}>
                Zrušit
              </Button>
              <Button type="submit" variant="contained" disabled={busy}>
                Uložit
              </Button>
            </DialogActions>
          )}
        </DialogForm>
      </Dialog>

      {prompt}
    </>
  );
}
