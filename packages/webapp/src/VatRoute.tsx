import { Alert, Button, IconButton } from "@mui/material";
import Remove from "@mui/icons-material/RemoveCircleOutline";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { Link, Navigate, useOutletContext } from "react-router";
import {
  declarationRequirements,
  law,
  profile,
  updateVatHistory,
  vatHistoryOf,
  type VatHistoryChange,
} from "@open-accounting/ontology";
import { LoaderButton } from "./LoaderButton.js";
import { ValidationField } from "./ValidationField.js";
import { vatOptions } from "./RegimeForm.js";
import type { Context } from "./Workspace.js";
import { date } from "./display.js";
import { errorText } from "./messages.js";
import { api, useAppDispatch } from "./state.js";
import { useAbsoluteNavigate } from "./navigation.js";
import { styled } from "@mui/material/styles";
import { SettingsContent, SetupPanel, SetupForm, FormActions } from "./Setup.styles.js";

const VatHistory = styled("div")({
  display: "grid",
  gap: 10,
  "& .vat-change": {
    display: "grid",
    alignItems: "start",
    gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr) auto",
    gap: 12,
  },
  "@media (max-width: 600px)": {
    "& .vat-change": { gridTemplateColumns: "minmax(0, 1fr) auto" },
    "& .vat-change > button": { gridColumn: 2, gridRow: "1 / 3", alignSelf: "center" },
  },
});

export function VatRoute() {
  const {
    workspace: {
      book: { company },
      role,
    },
    scope,
    root,
  } = useOutletContext<Context>();
  const dispatch = useAppDispatch();
  const navigate = useAbsoluteNavigate();
  const [update, { isLoading, error, reset }] = api.useUpdateVatMutation();
  const { control, handleSubmit, clearErrors } = useForm<VatHistoryChange>({
    resolver: zodResolver(updateVatHistory.schema),
    defaultValues: { previous: vatHistoryOf(company), periods: vatHistoryOf(company) },
  });
  const { fields, append, remove } = useFieldArray({ control, name: "periods" });
  const periods = useWatch({ control, name: "periods" });
  const annual = company.periods?.[0];
  const rules = declarationRequirements.run(
    company.kind ?? "company",
    annual?.regime,
    periods.map((p) => p.vatStatus),
  );
  const incompatible = annual?.flatTax && !rules.allowFlatTax;
  if (role !== "owner") return <Navigate to={root} replace />;

  async function save(change: VatHistoryChange) {
    const { data } = await update({ scope, data: change });
    if (!data) return;
    dispatch(api.util.upsertQueryEntries([{ endpointName: "workspace", arg: scope, value: data }]));
    void navigate(root, { replace: true });
  }
  function edited() {
    if (error) reset();
    clearErrors();
  }

  return (
    <SettingsContent className="setup">
      <SetupPanel className="setup-panel setup-wrap" variant="outlined">
        <SetupForm className="setup-form" noValidate onChange={edited} onSubmit={handleSubmit(save)}>
          <div>
            <h1>Nastavení DPH</h1>
            <p>
              {company.name} · {profile.from.slice(0, 4)}
            </p>
          </div>
          <VatHistory>
            {fields.map(({ id }, index) => (
              <div className={index ? "vat-change" : undefined} key={id}>
                {index > 0 && (
                  <Controller
                    name={`periods.${index}.from`}
                    control={control}
                    render={({ field: { ref, ...field }, fieldState }) => (
                      <ValidationField
                        {...field}
                        inputRef={ref}
                        name="vatFrom"
                        type="date"
                        label="Od"
                        required
                        issue={fieldState.error?.message}
                        slotProps={{
                          inputLabel: { shrink: true },
                          htmlInput: { min: profile.from, max: profile.through },
                        }}
                      />
                    )}
                  />
                )}
                <Controller
                  name={`periods.${index}.vatStatus`}
                  control={control}
                  render={({ field: { ref, ...field }, fieldState }) => (
                    <ValidationField
                      {...field}
                      inputRef={ref}
                      name={index ? "vatChange" : "vatStatus"}
                      select
                      fullWidth
                      required
                      label={index ? "Nový vztah k DPH" : "Stav k " + date(profile.from)}
                      issue={fieldState.error?.message}
                      slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
                    >
                      {vatOptions}
                    </ValidationField>
                  )}
                />
                {index > 0 && (
                  <IconButton
                    aria-label="Odebrat změnu DPH"
                    onClick={() => {
                      edited();
                      remove(index);
                    }}
                  >
                    <Remove />
                  </IconButton>
                )}
              </div>
            ))}
            <Button
              fullWidth
              size="small"
              data-action="vat-change"
              onClick={() => {
                edited();
                append({ from: "", vatStatus: periods.at(-1)?.vatStatus === "payer" ? "non-payer" : "payer" });
              }}
            >
              + Změna DPH během roku
            </Button>
          </VatHistory>
          <p>
            U vydaných faktur rozhoduje{" "}
            <a href={law.supply.section} target="_blank" rel="noopener">
              datum plnění
            </a>
            . Změna nesmí ovlivnit již vystavené faktury.
          </p>
          {incompatible && <Alert severity="warning">U plátce DPH nelze v tomto roce použít paušální daň</Alert>}
          {!company.dic && rules.requireDic && !error && (
            <Alert severity="info">Při uložení ověříme nové DIČ v ARES</Alert>
          )}
          {error && <Alert severity="error">{errorText(error)}</Alert>}
          <FormActions className="setup-actions">
            <Button component={Link} to={root} disabled={isLoading}>
              Zrušit
            </Button>
            <LoaderButton loading={isLoading} disabled={incompatible}>
              Uložit
            </LoaderButton>
          </FormActions>
        </SetupForm>
      </SetupPanel>
    </SettingsContent>
  );
}
