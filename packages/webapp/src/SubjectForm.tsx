import { useCallback, useState, type Dispatch, type SetStateAction } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { identifySubject, type SubjectIdentity } from "@open-accounting/ontology";
import { Button, Radio } from "@mui/material";
import Business from "@mui/icons-material/BusinessOutlined";
import Person from "@mui/icons-material/PersonOutline";
import Arrow from "@mui/icons-material/ArrowForward";
import Back from "@mui/icons-material/ArrowBack";
import { identityErrors } from "@open-accounting/cloud/onboarding";
import { AresFields, type AresSearch } from "./AresFields.js";
import { LoaderButton } from "./LoaderButton.js";
import type { Draft, Subjects } from "./subjectDraft.js";
import { styled } from "@mui/material/styles";
import { theme } from "./theme.js";
import { FormActions, SetupForm } from "./Setup.styles.js";

const BusinessKinds = styled("div")({
  marginBottom: 10,
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: 16,
  "& label": {
    cursor: "pointer",
    background: "#fff",
    border: "1px solid #d5daea",
    borderRadius: 12,
    padding: "11px 14px",
    display: "flex",
    alignItems: "center",
    gap: 10,
  },
  "& label:hover, & label:focus-within": { borderColor: theme.palette.primary.main },
  "& label.chosen": {
    boxShadow: `inset 0 0 0 1px ${theme.palette.primary.main}`,
    borderColor: theme.palette.primary.main,
    background: "#f6f5ff",
  },
  "& label > svg": { color: theme.palette.primary.main, fontSize: 26 },
  "& .MuiRadio-root": { marginLeft: "auto", padding: 4 },
  "& b": { fontWeight: 620 },
  "@media (max-width: 600px)": {
    gap: 8,
    "& label": { padding: "10px 8px", gap: 5 },
    "& label > svg": { fontSize: 21 },
  },
});

const IdentityForm = styled(SetupForm)({ position: "relative" });

const kinds = [
  { value: "osvc", title: "OSVČ", icon: Person },
  { value: "company", title: "Firma", icon: Business },
] as const;

export function SubjectForm({
  username,
  subjects,
  setSubjects,
  busy,
  back,
  next,
}: {
  username: string;
  subjects: Subjects;
  setSubjects: Dispatch<SetStateAction<Subjects>>;
  busy: boolean;
  back?: () => void;
  next: (identity: SubjectIdentity) => void;
}) {
  const { kind } = subjects;
  const creating = kind === "company" && !back;
  const draft = subjects[kind];
  const [pending, setPending] = useState<AresSearch>();
  const setDraft = useCallback((updated: Draft) => {
    setSubjects((current) => ({ ...current, [kind]: updated }));
  }, [kind, setSubjects]);
  const form = useForm<SubjectIdentity>({
    defaultValues: { ...draft.fields, kind },
    resolver: zodResolver(identifySubject.schema),
    mode: "onTouched",
  });
  const { handleSubmit, reset, getValues } = form;
  const currentDraft = () => ({ ...draft, fields: { ...draft.fields, ...getValues(), kind } });

  return (
    <IdentityForm
      className="setup-form setup-subject"
      aria-label="Subjekt"
      autoComplete="off"
      inert={busy}
      noValidate
      onSubmit={handleSubmit((identity) => {
        if (pending || busy) return;
        if (!draft.match || draft.notice) {
          // A cancelled or failed lookup can be retried without retyping the IČO.
          setPending({ field: "ico", target: { ico: identity.ico } });
          return;
        }
        if (Object.keys(identityErrors(identity, draft.match)).length) return;
        setDraft({ ...draft, fields: identity });
        next(identity);
      })}
    >
      <BusinessKinds role="radiogroup" aria-label="Typ subjektu">
        {kinds.map(({ value, title, icon: Icon }) => (
          <label key={value} className={kind === value ? "chosen" : ""}>
            <Icon />
            <b>{title}</b>
            <Radio
              size="small"
              name="kind"
              value={value}
              checked={kind === value}
              onChange={() => {
                setPending(undefined);
                setSubjects({ ...subjects, [kind]: currentDraft(), kind: value });
                reset({ ...subjects[value].fields, kind: value });
              }}
            />
          </label>
        ))}
      </BusinessKinds>
      <FormProvider {...form}>
        <AresFields
          username={username}
          kind={kind}
          draft={draft}
          setDraft={setDraft}
          pending={pending}
          setPending={setPending}
          autoFocus={!draft.fields.ico && (draft.suggestions?.matches.length ?? 0) > 1}
        />
      </FormProvider>
      <FormActions className="setup-actions">
        {back && (
          <Button
            startIcon={<Back />}
            data-action="back"
            onClick={() => {
              setDraft(currentDraft());
              back();
            }}
          >
            Zpět
          </Button>
        )}
        <LoaderButton loading={!!pending || busy} endIcon={creating ? undefined : <Arrow />}>
          {creating ? "Vytvořit subjekt" : "Pokračovat"}
        </LoaderButton>
      </FormActions>
    </IdentityForm>
  );
}
