import { useState } from "react";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useController, useForm } from "react-hook-form";
import { useOutletContext } from "react-router";
import { Alert, Button, Chip, DialogActions, DialogContent, DialogTitle, TableCell } from "@mui/material";
import { styled } from "@mui/material/styles";
import Add from "@mui/icons-material/Add";
import {
  annualVatStatuses, declarationRequirements, Dic, filingPeriodOf, law, VatDay, sameVatSettings, vatHistoryConflict, vatHistoryOf, VatSettings,
  type VatHistoryChange, type VatPeriod,
} from "@open-accounting/ontology";
import { date } from "./display.js";
import { Content, PageHeading, PageTitle } from "./layout.js";
import { LoaderButton } from "./LoaderButton.js";
import { errorText } from "./messages.js";
import { vatFilingPeriodLabel, vatFilingPeriodOptions, vatLabel, vatOptions } from "./RegimeForm.js";
import { RegisterRow, RegisterTable } from "./RegisterTable.js";
import { DeleteCell, SettingsDialog, SettingsPanel } from "./SettingsRegister.js";
import { actions, api, useAppDispatch } from "./state.js";
import { ValidationField } from "./ValidationField.js";
import { useWork } from "./WorkSession.js";
import type { Context } from "./Workspace.js";

const columns = [
  ["vatStatus", "Stav", "auto"],
  ["vatFilingPeriod", "Zdaňovací období", "32%"],
  ["from", "Platí od", "23%"],
] as const;

const VatPanel = styled(SettingsPanel)({
  "& .status": { display: "flex", alignItems: "center", flexWrap: "wrap", gap: "4px 10px", whiteSpace: "normal" },
  "& small.mobile-period": { display: "none" },
  "@container (max-width: 620px)": {
    "& colgroup, & tr > :nth-child(2)": { display: "none" },
    "& small.mobile-period": { display: "block" },
    "& th:nth-child(3)": { width: "26%" },
    "& th:last-child": { width: 52 },
  },
  "@container (max-width: 520px)": {
    "& th:nth-child(3)": { width: 104 },
    "& th:last-child": { width: 38 },
    "& thead th, & tbody td:not(.empty)": { paddingInline: 4, fontSize: 12 },
    "& thead th:first-child, & tbody td:first-child": { paddingLeft: 10 },
  },
});

function shiftDay(day: string, offset: number) {
  return new Date(Date.parse(day) + offset * 86_400_000).toISOString().slice(0, 10);
}

type DialogState = { previous: VatPeriod[]; index?: number; deleting?: boolean; confirmFor?: string };

export function VatRoute() {
  const { workspace: { book }, today } = useOutletContext<Context>();
  const previous = vatHistoryOf(book.company);
  const [dialog, open] = useState<DialogState>();
  return (
    <Content>
      <PageHeading>
        <PageTitle>Vztah k DPH</PageTitle>
        <Button variant="contained" data-action="vat-change" startIcon={<Add />} onClick={() => open({ previous })}>
          Přidat změnu
        </Button>
      </PageHeading>
      <VatPanel variant="outlined">
        <RegisterTable label="Vztah k DPH" columns={columns} minWidth={0} actionWidth={52}>
          {previous.map((period, index) => {
            const { from, vatStatus } = period;
            const next = previous[index + 1]?.from;
            const current = (!from || from <= today) && (!next || today < next);
            const filing = filingPeriodOf(period);
            const review = from === null && book.company.vatReview;
            return (
              <RegisterRow key={from ?? "opening"} onOpen={() => open({ previous, index })}
                aria-label={from ? "Upravit stav od " + date(from) : "Upravit počáteční stav DPH"}>
                <TableCell>
                  <div className="status">
                    <strong>{vatLabel[vatStatus]}</strong>
                    {current && <Chip label="Aktuální" />}
                  </div>
                  {review && <small>{review.confirmedFor ? "Potvrzeno k " + date(review.confirmedFor) : "Předvyplněno"}</small>}
                  {filing && <small className="mobile-period">{vatFilingPeriodLabel[filing]}</small>}
                </TableCell>
                <TableCell>{filing ? vatFilingPeriodLabel[filing] : "—"}</TableCell>
                <TableCell>{from ? date(from) : "Počáteční stav"}</TableCell>
                {from === null ? <TableCell /> : (
                  <DeleteCell title="Odstranit změnu" item={"od " + date(from)}
                    onClick={() => open({ previous, index, deleting: true })} />
                )}
              </RegisterRow>
            );
          })}
        </RegisterTable>
      </VatPanel>
      {dialog && <VatDialog {...dialog} close={() => open(undefined)} />}
    </Content>
  );
}

export function VatDialog({ previous, index, deleting, confirmFor, close }: DialogState & { close: () => void }) {
  const { scope, workspace: { book } } = useOutletContext<Context>();
  const dispatch = useAppDispatch();
  const work = useWork();
  const [update, { isLoading, error, reset }] = api.useUpdateVatMutation();
  const original = index === undefined ? undefined : previous[index];
  const initial = index === 0;
  const { company } = book;
  const confirmOpening = initial && !confirmFor && !!company.vatReview;
  const prior = index === undefined ? undefined : previous[index - 1]?.from;
  const next = index === undefined ? undefined : previous[index + 1]?.from;
  const min = prior ? shiftDay(prior, 1) : undefined;
  const max = next ? shiftDay(next, -1) : undefined;
  const schema = z.object({
    dic: z.string().optional(),
    keepFrom: z.string().optional(),
    from: initial ? z.null() : VatDay.refine((value) =>
      (!min || value >= min) && (!max || value <= max) &&
      !previous.some((p, i) => i !== index && p.from === value), "invalid-period"),
  }).and(VatSettings).transform(({ dic, keepFrom, ...input }, ctx): VatHistoryChange => {
    const rows = previous.filter((_, i) => i !== index);
    if (!deleting) {
      rows.push(input);
      // Preserve the later status in the same save, even when there are
      // already invoices which must keep their original tax treatment.
      if (initial && !confirmFor && keepFrom && original && !sameVatSettings(input, original)) {
        if (!VatDay.safeParse(keepFrom).success || (max && keepFrom > max))
          ctx.addIssue({ code: "custom", path: ["keepFrom"], message: "invalid-period" });
        else rows.push({ ...original, from: keepFrom });
      }
      rows.sort((a, b) => (a.from ?? "").localeCompare(b.from ?? ""));
    }
    const periods = rows.filter((p, i) => !i || !sameVatSettings(p, rows[i - 1]));
    if (!original && periods.length !== rows.length)
      ctx.addIssue({ code: "custom", path: ["vatStatus"], message: "unchanged-vat-status" });
    const change: VatHistoryChange = { previous, periods };
    if (confirmFor) change.confirmFor = confirmFor;
    else if (confirmOpening) change.confirmFor = "opening";
    if (!company.dic && !deleting && input.vatStatus !== "non-payer") {
      const parsed = Dic.safeParse(dic);
      if (parsed.success) change.dic = parsed.data;
      else ctx.addIssue({ code: "custom", path: ["dic"], message: dic?.trim() ? parsed.error.issues[0].message : "missing-vat-dic" });
    }
    return change;
  });
  const { control, handleSubmit, setValue, watch, formState: { isDirty, isSubmitted, touchedFields, errors } } =
    useForm<VatPeriod & { dic?: string; keepFrom?: string }, unknown, VatHistoryChange>({
      mode: "onTouched",
      defaultValues: { dic: "", keepFrom: "", ...original, from: original ? original.from : "" },
      resolver: zodResolver(schema),
    });
  const { field: { ref: fromRef, ...from } } = useController({
    control, name: "from", rules: { deps: isSubmitted || touchedFields.vatStatus ? ["vatStatus"] : [] },
  });
  const { field: { ref: statusRef, ...status } } = useController({
    control, name: "vatStatus", rules: { deps: ["vatFilingPeriod", "keepFrom", ...(isSubmitted || touchedFields.dic ? ["dic" as const] : [])] },
  });
  const { field: { ref: filingRef, ...filing } } = useController({
    control, name: "vatFilingPeriod", rules: { deps: ["vatStatus"] },
  });
  const { field: { ref: dicRef, ...dic } } = useController({ control, name: "dic" });
  const { field: { ref: keepFromRef, ...keepFrom } } = useController({ control, name: "keepFrom" });
  const draft = watch();
  const change = deleting || isDirty || confirmFor || confirmOpening ? schema.safeParse(draft).data : undefined;
  const conflict = change && vatHistoryConflict(book, change);
  const annual = company.periods?.[0];
  const rules = change && declarationRequirements.run(
    company.kind ?? "company", annual?.regime, annualVatStatuses(change.periods),
  );
  const incompatible = rules && annual?.flatTax && !rules.allowFlatTax;
  const merged = change && change.periods.length < previous.length - (deleting ? 1 : 0);
  const midyearChange = change?.periods.some((p, i, rows) =>
    p.from && !p.from.endsWith("-01-01") && p.vatStatus === "payer" &&
    (p.vatFilingPeriod === "quarterly" || rows[i - 1].vatStatus === "payer") &&
    !previous.some((old) => old.from === p.from && sameVatSettings(old, p)),
  );
  const dateError = errors.from?.message === "invalid-period"
    ? !original && previous.some(p => p.from === draft.from) ? "K tomuto datu už je stav DPH zadaný"
      : "Vyberte datum" + (min ? " od " + date(min) : "") + (max ? " do " + date(max) : "")
    : undefined;
  async function save(data: VatHistoryChange) {
    if (isLoading || incompatible || conflict) return;
    const result = await update({ scope, data });
    if (!result.data) return;
    dispatch(api.util.upsertQueryEntries([{ endpointName: "workspace", arg: scope, value: result.data }]));
    if (work.id) void dispatch(api.endpoints.workDetail.initiate({ scope, id: work.id }, { forceRefetch: true, subscribe: false }));
    dispatch(actions.notify(confirmFor ? "Vztah k DPH byl potvrzen." : deleting ? "Změna DPH byla odstraněna." : "Vztah k DPH byl uložen."));
    if (!confirmFor) close();
  }
  return (
    <SettingsDialog open maxWidth="sm" onClose={isLoading ? undefined : close} aria-labelledby="vat-title">
      <DialogTitle id="vat-title">
        {confirmFor ? "Potvrdit vztah k DPH k " + date(confirmFor) : deleting ? "Odstranit změnu DPH?" : initial ? "Upravit počáteční stav DPH" : original ? "Upravit změnu DPH" : "Nová změna DPH"}
      </DialogTitle>
      <DialogContent>
        <form id="vat-form" noValidate onChange={() => error && reset()} onSubmit={handleSubmit(save)}>
          {deleting && original?.from ? (
            <div>Odstraníte změnu od {date(original.from)}. Pro toto období bude platit předchozí stav.</div>
          ) : (
            <>
              {!initial && (
                <ValidationField {...from} name="vatFrom" inputRef={fromRef} type="date" label="Platí od"
                  required autoFocus slotProps={{ inputLabel: { shrink: true }, htmlInput: { min, max } }}
                  issue={dateError ? undefined : errors.from?.message} error={!!errors.from} helperText={dateError} />
              )}
              <ValidationField {...status} name={initial ? "vatStatus" : "vatChange"} inputRef={statusRef}
                value={status.value ?? ""} label="Vztah k DPH" select required autoFocus={initial}
                onChange={(event) => {
                  const payer = event.target.value === "payer";
                  setValue("vatFilingPeriod", payer ? original?.vatFilingPeriod ?? "monthly" : undefined);
                  status.onChange(event);
                }}
                slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
                issue={errors.vatStatus?.message}>
                {!original && <option value="" disabled>Vyberte stav</option>}
                {vatOptions}
              </ValidationField>
              {status.value === "payer" && (
                <ValidationField {...filing} inputRef={filingRef} value={filing.value ?? ""}
                  label="Zdaňovací období" select required issue={errors.vatFilingPeriod?.message}
                  slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
                  {vatFilingPeriodOptions}
                </ValidationField>
              )}
              {status.value === "identified-person" && (
                <ValidationField label="Zdaňovací období" value={vatFilingPeriodLabel.monthly} disabled />
              )}
              {status.value && status.value !== "non-payer" && !company.dic && (
                <ValidationField {...dic} inputRef={dicRef} label="DIČ" required placeholder="CZ12345678"
                  issue={errors.dic?.message} slotProps={{ inputLabel: { shrink: true } }} />
              )}
              {initial && !confirmFor && original && !sameVatSettings(original, draft) && (
                <ValidationField {...keepFrom} inputRef={keepFromRef} type="date" label="Původní stav zachovat od"
                  issue={errors.keepFrom?.message} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min, max } }} />
              )}
            </>
          )}
          {merged && <div>Navazující období se stejným nastavením DPH se sloučí.</div>}
          {midyearChange && (
            <Alert severity="info">
              Dobrovolná změna zdaňovacího období platí od 1. ledna. U změny během roku ověřte
              zákonný důvod podle <a href={law.vatFilingPeriodChange.section} target="_blank" rel="noopener">§ 99a</a> nebo § 99b.
            </Alert>
          )}
          {conflict ? (
            <Alert severity="warning">Změnu nelze uložit. Ovlivnila by vystavený doklad {conflict.number} s datem plnění {date(conflict.date)}.</Alert>
          ) : incompatible ? (
            <Alert severity="warning">U plátce DPH nelze v tomto roce použít paušální daň</Alert>
          ) : null}
          {error && <Alert severity="error">{errorText(error)}</Alert>}
        </form>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={isLoading}>Zrušit</Button>
        <LoaderButton form="vat-form" loading={isLoading} color={deleting ? "error" : "primary"}
          disabled={!!conflict || !!incompatible || (!deleting && !!original && !isDirty && !confirmFor && !confirmOpening)}>
          {confirmFor ? "Potvrdit" : confirmOpening && !isDirty ? "Potvrdit počáteční stav" : deleting ? "Odstranit" : original ? "Uložit změny" : "Přidat"}
        </LoaderButton>
      </DialogActions>
    </SettingsDialog>
  );
}
