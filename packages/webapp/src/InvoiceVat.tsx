import { useEffect, useState, type RefObject } from "react";
import { Alert, Button } from "@mui/material";
import { useOutletContext } from "react-router";
import { needsVatConfirmation, ProfileDay, vatHistoryOf, type VatPeriod } from "@open-accounting/ontology";
import { vatLabel } from "./RegimeForm.js";
import { VatDialog } from "./VatRoute.js";
import type { Context } from "./Workspace.js";

// Keep the draft mounted while the owner reviews the suggested VAT settings.
// Only resume a PDF preview automatically. Issuance always needs its own click.
export function useInvoiceVat(supply?: string, previewForm?: RefObject<HTMLFormElement | null>) {
  const { workspace: { book: { company }, role } } = useOutletContext<Context>();
  const day = ProfileDay.safeParse(supply).data;
  const pending = day && needsVatConfirmation(company, day);
  const [dialog, open] = useState<{ previous: VatPeriod[]; day: string; preview: boolean }>();
  useEffect(() => {
    if (pending || !dialog) return;
    open(undefined);
    if (dialog.preview && day === dialog.day) previewForm?.current?.requestSubmit();
  }, [pending, dialog, day, previewForm]);

  function request(preview = false) {
    if (pending && role === "owner") open({ previous: vatHistoryOf(company), day, preview });
    return !!pending;
  }
  const notice = pending && (
    <Alert severity="info" sx={{ mb: 2 }} action={role === "owner" && (
      <Button color="inherit" size="small" onClick={() => request()}>Zkontrolovat</Button>
    )}>
      {role === "owner"
        ? <>Navržený vztah k DPH · <strong>{vatLabel[vatHistoryOf(company)[0].vatStatus]}</strong></>
        : "Před vystavením faktury musí správce potvrdit vztah k DPH"}
    </Alert>
  );
  return {
    notice, request,
    dialog: dialog && pending && (
      <VatDialog index={0} previous={dialog.previous} confirmFor={dialog.day}
        close={() => open(undefined)} />
    ),
  };
}
