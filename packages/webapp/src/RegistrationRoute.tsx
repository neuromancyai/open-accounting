import { Alert, Button } from "@mui/material";
import { styled } from "@mui/material/styles";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { Link, Navigate, useLocation, useOutletContext } from "react-router";
import { Registration, law } from "@open-accounting/ontology";
import { InvoiceFacts, InvoicePanel } from "./Agendas.styles.js";
import { Content, PageHeading, PageTitle } from "./layout.js";
import { border } from "./theme.js";
import { LoaderButton } from "./LoaderButton.js";
import { ValidationField } from "./ValidationField.js";
import type { Context } from "./Workspace.js";
import { errorText } from "./messages.js";
import { agendaPath } from "./paths.js";
import { api, useAppDispatch } from "./state.js";
import { SettingsContent, SetupPanel, SetupForm, FormActions } from "./Setup.styles.js";

const RegistrationFacts = styled(InvoiceFacts)({
  display: "block",
  padding: 0,
  "& > div": { padding: 16 },
  "& > div + div": { borderLeft: 0, borderTop: border },
  "& b": { minWidth: 0 },
});

export function RegistrationRoute() {
  const { workspace: { book: { company } } } = useOutletContext<Context>();
  const { name, kind, seat, ico, dic, registry } = company;
  return (
    <Content style={{ overflowY: "auto" }}>
      <PageHeading><PageTitle>Údaje o zápisu</PageTitle></PageHeading>
      <InvoicePanel variant="outlined">
        <RegistrationFacts>
          <div className="party">
            <span>{kind === "osvc" ? "OSVČ" : "Firma"}</span>
            <strong>{name}</strong>
            <div>{seat}</div>
            <div>IČO {ico}</div>
            {dic && <div>DIČ {dic}</div>}
          </div>
          <div>
            {typeof registry === "object" ? (
              <>
                <div><span>Evidence</span><b>{registry.type === "commercial" ? "Obchodní rejstřík"
                  : registry.type === "trade" ? "Živnostenský rejstřík" : "Jiná evidence"}</b></div>
                {registry.type === "commercial" && (
                  <>
                    <div><span>Rejstříkový soud</span><b>{registry.court}</b></div>
                    <div><span>Oddíl</span><b>{registry.section}</b></div>
                    <div><span>Vložka</span><b>{registry.entry}</b></div>
                  </>
                )}
                {registry.type === "other" && <div><span>Údaj o zápisu</span><b>{registry.description}</b></div>}
              </>
            ) : (
              <div><span>Údaj o zápisu</span><b>{registry || "Neuvedeno"}</b></div>
            )}
          </div>
        </RegistrationFacts>
      </InvoicePanel>
    </Content>
  );
}

export function CompleteRegistration() {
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
  const [update, { isLoading, error }] = api.useUpdateRegistrationMutation();
  const { control, handleSubmit, watch } = useForm<Registration>({
    resolver: zodResolver(Registration),
    mode: "onTouched",
    defaultValues: kind === "osvc"
      ? { type: "other", description: "" }
      : { type: "commercial", court: "", section: "", entry: "" },
  });
  const type = watch("type");
  if (role !== "owner") return <Navigate to={root} replace />;
  if (registry)
    return <Navigate to={fromIssue ? { pathname: agendaPath(root, register) + "/new", search } : root + "/settings/registration"} replace />;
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
            <h1>Doplnit zápis</h1>
            <p>
              {name} ·{" "}
              <a href={law.business.section} target="_blank" rel="noopener">
                § 435 občanského zákoníku
              </a>
            </p>
          </div>
          <Alert severity="info">ARES nevrátil údaje o zápisu. Doplňte je před vystavením první faktury.</Alert>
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
