import { useId } from "react";
import { useForm } from "react-hook-form";
import { Alert, Button, Checkbox, FormControlLabel, Radio } from "@mui/material";
import Back from "@mui/icons-material/ArrowBack";
import Arrow from "@mui/icons-material/ArrowForward";
import {
  completeDeclaration,
  businessRegimes,
  declarationRequirements,
  law,
  openBusiness,
  periodsOf,
  vatHistoryOf,
  profile,
  type Company,
  type Declaration,
  NewCompany,
  type VatStatus,
} from "@open-accounting/ontology";
import { ValidationField } from "./ValidationField.js";
import { LoaderButton } from "./LoaderButton.js";
import { errorText, validationText } from "./messages.js";
import { styled } from "@mui/material/styles";
import { theme } from "./theme.js";
import { FormActions, SetupForm } from "./Setup.styles.js";

const RegimeEditor = styled(SetupForm)({
  "& small": { display: "block", lineHeight: 1.5, color: "#54617b" },
  "& b": { fontSize: 15, fontWeight: 600 },
  "& .regime-fixed": { background: "#f6f5ff", borderRadius: 10, padding: "14px 18px" },
  "& .flat-tax .MuiFormControlLabel-root": { marginRight: 0 },
  "& .flat-tax small": { marginLeft: 27 },
});

const RegimeChoices = styled("fieldset")({
  border: 0,
  margin: 0,
  minWidth: 0,
  padding: 0,
  display: "grid",
  gap: 9,
  "& legend": { padding: "0 0 2px", fontWeight: 600 },
  "& label": {
    display: "flex",
    gap: 8,
    alignItems: "center",
    cursor: "pointer",
    border: "1px solid #d5daea",
    padding: 10,
    borderRadius: 10,
  },
  "& label:is(:hover, :focus-within, .chosen)": { borderColor: theme.palette.primary.main, background: "#f6f5ff" },
});

export const vatLabel = {
  payer: "Plátce DPH",
  "non-payer": "Neplátce DPH",
  "identified-person": "Identifikovaná osoba",
} as const;
export const regimeLabel = {
  accounting: "Podvojné účetnictví",
  "tax-records": "Daňová evidence",
  undecided: "Pouze fakturace",
  "simple-accounting": "Jednoduché účetnictví",
} as const;
const explanations = {
  "tax-records": "Příjmy eviduji při úhradě faktury, i když využívám paušál.",
  accounting: "Výnosy účtuji podle data plnění.",
  undecided: "Zatím nevím. Evidenci doplním později.",
};
const select = { select: { native: true }, inputLabel: { shrink: true } };
const year = profile.from.slice(0, 4);
export const vatOptions = Object.entries(vatLabel).map(([v, label]) => (
  <option key={v} value={v}>
    {label}
  </option>
));
type Editor = {
  regime: Declaration["regime"] | "";
  vatStatus: VatStatus | "";
  expenseMethod: NonNullable<Declaration["expenseMethod"]> | "";
  flatTax: boolean;
};

export function RegimeForm({
  company,
  mode,
  busy,
  save,
  back,
}: {
  company: Company;
  mode: "continue" | "create" | "complete";
  busy: boolean;
  save: (company: NewCompany) => void;
  back: (draft: Company) => void;
}) {
  const flatTaxHelp = useId();
  const completing = mode === "complete";
  const kind = company.kind ?? "company";
  const initial = completing ? periodsOf(company)[0] : company.periods?.[0];
  const locked = completing && initial?.regime !== "undecided";
  const {
    watch,
    handleSubmit,
    setError,
    clearErrors,
    setValue,
    formState: { errors },
  } = useForm<Editor>({
    defaultValues: {
      regime: kind === "company" ? businessRegimes.company[0] : completing && !locked ? "" : (initial?.regime ?? ""),
      vatStatus: initial?.vatStatus ?? "",
      expenseMethod: initial?.expenseMethod ?? "",
      flatTax: !!initial?.flatTax,
    },
  });
  const [regime, vatStatus, expenses, flat] = watch(["regime", "vatStatus", "expenseMethod", "flatTax"]);
  const existingHistory = completing ? vatHistoryOf(company) : undefined;
  const statuses = existingHistory?.map((p) => p.vatStatus) ?? (vatStatus ? [vatStatus] : []);
  const {
    expenses: showExpenses,
    allowFlatTax: canUseFlat,
    requireDic,
  } = declarationRequirements.run(kind, regime || undefined, statuses);
  const missingDic = !completing && requireDic && !company.dic;
  const flatTax = canUseFlat && flat;
  // The editor asks once for annual choices. The contract checks every VAT period.
  function draft() {
    const declaration = {
      regime,
      ...(flatTax ? { flatTax: true as const } : showExpenses && expenses ? { expenseMethod: expenses } : {}),
    };
    return {
      ...company,
      kind,
      periods: (existingHistory ?? [{ vatStatus, from: profile.from }]).map((p) => ({ ...declaration, ...p })),
    };
  }
  function submit() {
    if (missingDic || busy) return;
    const result = openBusiness.schema.safeParse(draft());
    if (!result.success) {
      for (const { path, message } of result.error.issues) {
        const key = path.at(-1);
        const error = { type: "contract", message };
        if (key === "vatStatus" || key === "regime" || key === "expenseMethod") setError(key, error);
        else setError("root", error);
      }
      return;
    }
    try {
      if (completing) completeDeclaration.run(company, result.data.periods[0]);
      save(result.data);
    } catch (error) {
      setError("root", { message: errorText(error), type: "server" });
    }
  }
  function goBack() {
    // The preceding step lets the user supply a missing DIČ without losing VAT choices.
    const result = NewCompany.safeParse(draft());
    back(result.success ? result.data : company);
  }
  return (
    <RegimeEditor
      className="setup-form regime-form"
      noValidate
      onSubmit={handleSubmit(submit)}
      onChange={() => clearErrors()}
    >
      {completing && (
        <div>
          <h1>Doplnění evidence</h1>
          <p>
            {company.name} · {year} · CZK
          </p>
        </div>
      )}
      {kind === "company" || locked ? (
        <div className="regime-fixed">
          <b>{regime && regimeLabel[regime]}</b>
          {kind === "company" && (
            <small>
              Pro českou obchodní společnost podle{" "}
              <a href={law.duty.section} target="_blank" rel="noopener">
                § 4 zákona o účetnictví
              </a>
              .
            </small>
          )}
        </div>
      ) : (
        <RegimeChoices>
          <legend>Jak nyní vedete evidenci za rok {year}?</legend>
          <small>
            <a href={law.duty.section} target="_blank" rel="noopener" title="§ 4 zákona o účetnictví">
              Od kdy musím vést účetnictví? (§ 4)
            </a>
          </small>
          {businessRegimes.osvc.map((key) =>
            completing && key === "undecided" ? null : (
              <label key={key} className={regime === key ? "chosen" : ""}>
                <Radio
                  name="regime"
                  value={key}
                  checked={regime === key}
                  required
                  onChange={() => setValue("regime", key)}
                  size="small"
                />
                <span>
                  <b>{regimeLabel[key]}</b>
                  <small>{explanations[key]}</small>
                </span>
              </label>
            ),
          )}
          {errors.regime && <Alert severity="error">{validationText(errors.regime.message)}</Alert>}
        </RegimeChoices>
      )}
      {!completing && (
        <ValidationField
          name="vatStatus"
          label="Aktuální vztah k DPH"
          select
          required
          slotProps={select}
          issue={missingDic ? "missing-vat-dic" : errors.vatStatus?.message}
          value={vatStatus}
          onChange={(e) => {
            setValue("vatStatus", e.target.value as Editor["vatStatus"]);
            setValue("flatTax", false);
          }}
        >
          <option value="">Vyberte možnost</option>
          {vatOptions}
        </ValidationField>
      )}
      {canUseFlat && (
        <div className="flat-tax">
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                name="flatTax"
                checked={flat}
                slotProps={{ input: { "aria-describedby": flatTaxHelp } }}
                onChange={(e) => setValue("flatTax", e.target.checked)}
              />
            }
            label="Jsem v režimu paušální daně"
          />
          <small id={flatTaxHelp}>
            V tomto režimu neukládáme způsob uplatnění výdajů. Výši ani splnění podmínek{" "}
            <a href={law.flatTax.section} target="_blank" rel="noopener">
              paušální daně
            </a>{" "}
            zatím neověřujeme.
          </small>
        </div>
      )}
      {showExpenses && (
        <ValidationField
          className="expense-method"
          select
          fullWidth
          name="expenseMethod"
          label="Jak uplatňujete výdaje?"
          disabled={flatTax}
          required={locked && !flatTax}
          slotProps={select}
          value={expenses}
          issue={errors.expenseMethod?.message}
          onChange={(e) => setValue("expenseMethod", e.target.value as Editor["expenseMethod"])}
        >
          <option value="">{locked ? "Vyberte možnost" : "Doplním později"}</option>
          <option value="actual">Skutečné výdaje</option>
          <option value="percentage">Procentem z příjmů</option>
        </ValidationField>
      )}
      {errors.root && (
        <Alert severity="error">
          {errors.root.type === "server" ? errors.root.message : validationText(errors.root.message)}
        </Alert>
      )}
      <FormActions className="setup-actions">
        <Button data-action="back" startIcon={<Back />} onClick={goBack} disabled={busy}>
          Zpět
        </Button>
        <LoaderButton loading={busy} disabled={missingDic} endIcon={mode === "continue" ? <Arrow /> : undefined}>
          {completing ? "Uložit" : mode === "continue" ? "Pokračovat" : "Vytvořit subjekt"}
        </LoaderButton>
      </FormActions>
    </RegimeEditor>
  );
}
