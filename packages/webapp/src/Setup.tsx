import { useEffect, useState } from "react";
import { Alert, Button, Step, StepLabel, Stepper } from "@mui/material";
import Arrow from "@mui/icons-material/ArrowForward";
import { LoaderButton } from "./LoaderButton.js";
import { PlanForm } from "./PlanForm.js";
import { SubjectForm } from "./SubjectForm.js";
import { editIdentity, initialSubjects, searchName, suggest } from "./subjectDraft.js";
import { Link } from "react-router";
import { UserProfile, type InitialSubject } from "@open-accounting/cloud/onboarding";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { Onboarding } from "@open-accounting/cloud";
import { businessRegimes, type SubjectIdentity } from "@open-accounting/ontology";
import { RegimeForm } from "./RegimeForm.js";
import { useIdentity, useSignOut } from "./App.js";
import { Brand, Footer } from "./Launcher.js";
import { api, useAppDispatch } from "./state.js";
import { ValidationField } from "./ValidationField.js";
import { errorText } from "./messages.js";
import { useAbsoluteNavigate } from "./navigation.js";
import { startPath, subjectRoot } from "./paths.js";
import { SetupForm, FormActions, WizardMain, Wizard, SetupPanel } from "./Setup.styles.js";
import { Launch, LaunchHeader } from "./Launcher.styles.js";

const labels = { profile: "Uživatel", subject: "Subjekt", regime: "Evidence", plan: "Tarif" };
type StepId = keyof typeof labels;
type Stage =
  | { id: "profile" | "subject" }
  | { id: "regime"; identity: SubjectIdentity }
  | { id: "plan"; company: InitialSubject };
const fullName = (person: UserProfile) => [person.firstName, person.lastName].join(" ").trim();
function ProfileForm({
  person,
  busy,
  existing,
  next,
}: {
  person: UserProfile;
  busy: boolean;
  existing: boolean;
  next: (profile: UserProfile) => Promise<void>;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<UserProfile>({
    defaultValues: person,
    resolver: zodResolver(UserProfile),
    mode: "onTouched",
  });
  const { ref: firstRef, ...first } = register("firstName");
  const { ref: lastRef, ...last } = register("lastName");
  return (
    <SetupForm className="setup-form" noValidate aria-label={labels.profile} onSubmit={handleSubmit(next)}>
      <ValidationField
        {...first}
        inputRef={firstRef}
        label="Jméno"
        required
        autoFocus
        autoComplete="given-name"
        issue={errors.firstName?.message}
        slotProps={{ input: { readOnly: busy } }}
      />
      <ValidationField
        {...last}
        inputRef={lastRef}
        label="Příjmení"
        required
        autoComplete="family-name"
        issue={errors.lastName?.message}
        slotProps={{ input: { readOnly: busy } }}
      />
      <FormActions className="setup-actions">
        <LoaderButton loading={busy} endIcon={<Arrow />}>
          {existing ? "Uložit profil" : "Pokračovat"}
        </LoaderButton>
      </FormActions>
    </SetupForm>
  );
}

export function Setup() {
  const { session: current, change } = useIdentity();
  const session = current!;
  const signOut = useSignOut();
  const navigate = useAbsoluteNavigate();
  const dispatch = useAppDispatch();
  const [onboard] = api.useOnboardMutation({ selectFromResult: () => ({}) });
  const [create] = api.useCreateCompanyMutation({ selectFromResult: () => ({}) });
  const first = !session.profile;
  const existing = first && session.companies.length > 0;
  const [stage, setStage] = useState<Stage>({ id: first ? "profile" : "subject" });
  const step = stage.id;
  const [person, setPerson] = useState<UserProfile>(session.profile ?? { firstName: "", lastName: "" });
  const [subjects, setSubjects] = useState(() => initialSubjects(fullName(person)));
  const [osvcDraft, setOsvcDraft] = useState<InitialSubject>();
  const steps: StepId[] = first ? ["profile"] : [];
  if (!existing) {
    steps.push("subject");
    if (subjects.kind === "osvc") steps.push("regime");
    if (first) steps.push("plan");
  }
  const [search] = api.useSearchAresMutation({ selectFromResult: () => ({}) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    document.title = labels[step] + " · Open Accounting";
  }, [step]);

  function selectSubject(identity: SubjectIdentity) {
    setError("");
    if (identity.kind === "osvc") setStage({ id: "regime", identity });
    else finish({ ...identity, declaration: { regime: businessRegimes.company[0] } });
  }

  function finish(company: InitialSubject) {
    setError("");
    if (company.kind === "osvc") setOsvcDraft(company);
    if (first) setStage({ id: "plan", company });
    else void save(person, company);
  }

  async function save(profile: UserProfile, company?: InitialSubject, plan?: Onboarding["plan"]) {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const username = session.username;
      if (first) {
        const updated = await onboard({ username, data: { profile, company, plan } }).unwrap();
        change(updated, startPath(updated));
      } else if (company) {
        const added = await create({ username, data: company }).unwrap();
        dispatch(
          api.util.updateQueryData("session", undefined, (s) => {
            s?.companies.push(added);
          }),
        );
        void navigate(subjectRoot(added.id), { replace: true });
      }
    } catch (e) {
      // A registry entry may change between selection and final submission.
      const problem = (e as { data?: { error?: string; errors?: { pointer: string }[] } })?.data;
      const field =
        problem?.errors?.[0]?.pointer?.split("/").at(-1) ?? (problem?.error?.startsWith("ares-") ? "ico" : undefined);
      if (company?.kind === "osvc" && (field === "flatTax" || problem?.error === "invalid-flat-tax")) {
        setStage({ id: "regime", identity: company });
        setError(errorText(e));
      } else if (company && (field === "name" || field === "ico" || field === "dic" || field === "seat")) {
        const { kind } = subjects;
        const draft = subjects[kind];
        setSubjects({
          ...subjects,
          [kind]: { ...draft, fields: company, match: undefined, notice: { field, message: errorText(e) } },
        });
        setStage({ id: "subject" });
      } else setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function next(updated: UserProfile) {
    if (busy) return;
    if (existing) return save(updated);
    setError("");
    const name = fullName(updated);
    const previous = fullName(person);
    if (name !== previous && subjects.osvc.fields.name === previous) {
      let osvc = editIdentity(subjects.osvc, "name", name);
      const term = searchName(name);
      if (term) {
        setBusy(true);
        try {
          const results = await search({ username: session.username, filter: { name: term, start: 0 } }).unwrap();
          osvc = suggest(osvc, "name", results);
        } catch (e) {
          osvc.notice = { field: "name", message: errorText(e) };
        } finally {
          setBusy(false);
        }
      }
      setSubjects({ ...subjects, osvc });
    }
    setPerson(updated);
    setStage({ id: "subject" });
  }
  return (
    <Launch className="setup">
      <LaunchHeader>
        <Brand />
        {session.profile && session.companies.length ? (
          <Button component={Link} to={startPath(session)} disabled={busy}>
            Zrušit
          </Button>
        ) : (
          <Button data-action="logout" onClick={signOut} disabled={busy}>
            Odhlásit se
          </Button>
        )}
      </LaunchHeader>
      <WizardMain>
        <Wizard className="setup-wrap" data-step={step}>
          {!existing && (
            <Stepper alternativeLabel activeStep={steps.indexOf(step)}>
              {steps.map((id) => (
                <Step key={id}>
                  <StepLabel>{labels[id]}</StepLabel>
                </Step>
              ))}
            </Stepper>
          )}
          {stage.id === "plan" ? (
            <PlanForm
              busy={busy}
              error={error}
              back={() => {
                setError("");
                setStage(stage.company.kind === "osvc" ? { id: "regime", identity: stage.company } : { id: "subject" });
              }}
              save={(plan) => void save(person, stage.company, plan)}
            />
          ) : (
            <SetupPanel className="setup-panel" variant="outlined">
              {step === "profile" && <ProfileForm person={person} busy={busy} existing={existing} next={next} />}
              {step === "subject" && (
                <SubjectForm
                  username={session.username}
                  subjects={subjects}
                  setSubjects={setSubjects}
                  busy={busy}
                  back={first ? () => setStage({ id: "profile" }) : undefined}
                  next={selectSubject}
                />
              )}
              {stage.id === "regime" && (
                <RegimeForm
                  company={stage.identity}
                  declaration={osvcDraft?.ico === stage.identity.ico ? osvcDraft.declaration : undefined}
                  busy={busy}
                  mode={first ? "continue" : "create"}
                  save={(updated) => finish({ ...stage.identity, declaration: updated })}
                  back={(updated) => {
                    setOsvcDraft(updated && { ...stage.identity, declaration: updated });
                    setStage({ id: "subject" });
                    setError("");
                  }}
                />
              )}
              {error && <Alert severity="error">{error}</Alert>}
            </SetupPanel>
          )}
        </Wizard>
      </WizardMain>
      <Footer />
    </Launch>
  );
}
