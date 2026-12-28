import { Alert, Button, Radio } from "@mui/material";
import { styled } from "@mui/material/styles";
import Back from "@mui/icons-material/ArrowBack";
import Selected from "@mui/icons-material/CheckCircleRounded";
import { SignUpPlan } from "@open-accounting/cloud/onboarding";
import { LoaderButton } from "./LoaderButton.js";
import { PlanDetails, PlanGrid, plans } from "./PlanDetails.js";
import { theme } from "./theme.js";
import { SetupForm, FormActions } from "./Setup.styles.js";

const Plans = styled(SetupForm)({
  gap: 26,
  "@media (max-width: 900px)": { width: "min(440px, 100%)", margin: "0 auto", gap: 18 },
});

const PlanCard = styled("label")({
  display: "flex",
  flexDirection: "column",
  gap: 20,
  padding: "24px clamp(16px, 2vw, 26px)",
  borderRadius: 18,
  border: "1px solid #dfe3ef",
  background: "linear-gradient(140deg, #f8f9ff, white 55%)",
  boxShadow: "0 8px 26px #19223708",
  cursor: "pointer",
  "&:has(input:checked)": {
    borderColor: theme.palette.primary.main,
    boxShadow: `inset 0 0 0 1px ${theme.palette.primary.main}, 0 12px 30px #5549d614`,
    background: "linear-gradient(140deg, #f0efff, white 58%)",
  },
  "&:has(input:focus-visible)": { outline: "3px solid #b5b2ff", outlineOffset: 3 },
  "&:has(input:disabled)": { cursor: "not-allowed", color: "#465169" },
  "&:has(input:disabled) .benefits svg": { color: "#687791", background: "#eef1f7" },
  "& .MuiRadio-root": { padding: 0, marginLeft: "auto" },
  "& .plan-heading": { flexWrap: "wrap" },
  "@media (max-width: 1160px)": { padding: "17px 16px 20px", gap: 13 },
  "@media (min-width: 901px) and (max-width: 1030px), (max-width: 360px)": {
    "& .plan-heading": { gap: 6 },
    "& .plan-heading > svg": { width: 28, height: 28 },
    "& .plan-heading b": { fontSize: 16 },
    "& .soon": { paddingInline: 4 },
  },
});

export function PlanForm({
  busy,
  error,
  back,
  save,
}: {
  busy: boolean;
  error: string;
  back: () => void;
  save: (plan: typeof SignUpPlan.value) => void;
}) {
  return (
    <Plans
      className="setup-form"
      aria-label="Tarif"
      onSubmit={(event) => {
        event.preventDefault();
        const result = SignUpPlan.safeParse(new FormData(event.currentTarget).get("plan"));
        if (result.success) save(result.data);
      }}
    >
      <PlanGrid className="plan-options" role="radiogroup" aria-label="Tarif">
        {plans.map((plan) => (
          <PlanCard key={plan.id}>
            <PlanDetails plan={plan}>
              {plan.id === SignUpPlan.value ? (
                <Radio name="plan" value={plan.id} defaultChecked required checkedIcon={<Selected />} />
              ) : (
                <Radio name="plan" value={plan.id} disabled />
              )}
            </PlanDetails>
          </PlanCard>
        ))}
      </PlanGrid>
      {error && <Alert severity="error">{error}</Alert>}
      <FormActions className="setup-actions">
        <Button data-action="back" startIcon={<Back />} onClick={back} disabled={busy}>
          Zpět
        </Button>
        <LoaderButton loading={busy}>Začít účtovat</LoaderButton>
      </FormActions>
    </Plans>
  );
}
