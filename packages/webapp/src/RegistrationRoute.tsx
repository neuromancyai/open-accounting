import { Alert, Button } from "@mui/material";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { Link, Navigate, useLocation, useOutletContext } from "react-router";
import { Registration, law } from "@open-accounting/ontology";
import { LoaderButton } from "./LoaderButton.js";
import { ValidationField } from "./ValidationField.js";
import type { Context } from "./Workspace.js";
import { errorText } from "./messages.js";
import { agendaPath } from "./paths.js";
import { api, useAppDispatch } from "./state.js";
import { SettingsContent, SetupPanel, SetupForm, FormActions } from "./Setup.styles.js";

export function RegistrationRoute() {
  const {
    workspace: { book, role },
    scope,
    root,
  } = useOutletContext<Context>();
  const { registry, kind, name } = book.company;
  const { state } = useLocation();
  const fromIssue = state?.beforeIssue === true;
  const register = state?.register === "issuedAdvance" ? "issuedAdvance" : "invoice";
  const search = fromIssue && typeof state.search === "string" ? state.search : "";
  const evidence = new URLSearchParams(search).get("evidence");
  const dispatch = useAppDispatch();
  const [update, { isLoading, error, isSuccess }] = api.useUpdateRegistrationMutation();
  const { control, handleSubmit, watch } = useForm<Registration>({
    resolver: zodResolver(Registration),
    mode: "onTouched",
    defaultValues:
      typeof registry === "object"
        ? registry
        : kind === "osvc"
          ? { type: "other", description: registry ?? "" }
          : { type: "commercial", court: "", section: "", entry: "" },
  });
  const type = watch("type");
  if (role !== "owner") return <Navigate to={root} replace />;
  if (isSuccess && registry)
    return <Navigate to={fromIssue ? { pathname: agendaPath(root, register) + "/new", search } : root} replace />;
  async function save(record: Registration) {
    const { data } = await update({ scope, data: record });
    if (!data) return;
    dispatch(api.util.upsertQueryEntries([{ endpointName: "workspace", arg: scope, value: data }]));
  }
  return (
    <SettingsContent className="setup">
      <SetupPanel className="setup-panel setup-wrap" variant="outlined">
        <SetupForm className="setup-form" noValidate onSubmit={handleSubmit(save)}>
          <div>
            <h1>Údaje o zápisu</h1>
            <p>
              {name} ·{" "}
              <a href={law.business.section} target="_blank" rel="noopener">
                § 435 občanského zákoníku
              </a>
            </p>
          </div>
          {!registry && (
            <Alert severity="info">ARES nevrátil údaje o zápisu. Doplňte je před vystavením první faktury.</Alert>
          )}
          {kind !== "osvc" && typeof registry === "string" && <p>Dosavadní údaj o zápisu · {registry}</p>}
          {kind === "osvc" && (
            <Controller
              name="type"
              control={control}
              render={({ field: { ref, ...field } }) => (
                <ValidationField
                  {...field}
                  inputRef={ref}
                  select
                  label="Evidence"
                  slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
                >
                  <option value="trade">Živnostenský rejstřík</option>
                  <option value="commercial">Obchodní rejstřík</option>
                  <option value="other">Jiná evidence</option>
                </ValidationField>
              )}
            />
          )}
          {type === "trade" && <p>Podnikatel je zapsán v živnostenském rejstříku</p>}
          {(["court", "section", "entry", "description"] as const).map((key) => {
            if (type === "trade" || (key === "description") !== (type === "other")) return null;
            return (
              <Controller
                key={key}
                control={control}
                name={key}
                defaultValue=""
                render={({ field: { ref, ...field }, fieldState }) => (
                  <ValidationField
                    {...field}
                    inputRef={ref}
                    required
                    label={
                      {
                        court: "Rejstříkový soud",
                        section: "Oddíl",
                        entry: "Vložka",
                        description: "Údaj o zápisu v evidenci",
                      }[key]
                    }
                    issue={fieldState.error?.message}
                  />
                )}
              />
            );
          })}
          {error && <Alert severity="error">{errorText(error)}</Alert>}
          <FormActions className="setup-actions">
            <Button
              component={Link}
              to={evidence ? root + "/inbox/" + encodeURIComponent(evidence) : root}
              disabled={isLoading}
            >
              Zrušit
            </Button>
            <LoaderButton loading={isLoading}>{fromIssue ? "Uložit a pokračovat" : "Uložit"}</LoaderButton>
          </FormActions>
        </SetupForm>
      </SetupPanel>
    </SettingsContent>
  );
}
