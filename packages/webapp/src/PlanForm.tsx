import { Alert, Button, Radio } from "@mui/material";
import { styled } from "@mui/material/styles";
import Back from "@mui/icons-material/ArrowBack";
import Check from "@mui/icons-material/CheckRounded";
import Selected from "@mui/icons-material/CheckCircleRounded";
import { SignUpPlan } from "@open-accounting/cloud/onboarding";
import { LoaderButton } from "./LoaderButton.js";
import { theme } from "./theme.js";
import { SetupForm, FormActions } from "./Setup.styles.js";

const Plans = styled(SetupForm)({
  gap: 26,
  "@media (max-width: 700px)": { width: "min(440px, 100%)", margin: "0 auto", gap: 18 },
});

const PlanOptions = styled("div")({
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: 20,
  "@media (max-width: 700px)": { gridTemplateColumns: "minmax(0, 1fr)", gap: 14 },
});

const PlanCard = styled("label")({
  display: "flex",
  flexDirection: "column",
  gap: 22,
  padding: "26px 28px 30px",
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
  "& .plan-heading": { display: "flex", alignItems: "center", gap: 11 },
  "& .plan-heading b": { fontSize: 20, fontWeight: 650, letterSpacing: "-0.03em" },
  "& .soon": {
    fontSize: 12,
    fontWeight: 600,
    color: "#58518a",
    background: "#edecfa",
    borderRadius: 20,
    padding: "4px 10px",
  },
  "& .price": { display: "flex", alignItems: "baseline", gap: "4px 9px", flexWrap: "wrap" },
  "& .price strong": { fontSize: 34, fontWeight: 680, letterSpacing: "-0.045em", lineHeight: 1.15 },
  "& .price small": { fontSize: 13 },
  "@media (max-width: 760px)": { paddingInline: 20 },
  "@media (max-width: 700px)": {
    padding: "17px 19px 20px",
    gap: 13,
    "& .plan-heading": { gap: 8 },
    "& .plan-heading b": { fontSize: 18 },
    "& .plan-heading > svg": { width: 36, height: 36 },
    "& .price strong": { fontSize: 27 },
    "& .soon": { fontSize: 11, padding: "3px 7px" },
  },
});

const Benefits = styled("span")({
  display: "grid",
  gap: 13,
  fontSize: 15,
  lineHeight: 1.4,
  "& > span": { display: "flex", gap: 10, alignItems: "center" },
  "& svg": {
    fontSize: 20,
    padding: 2,
    borderRadius: "50%",
    background: "#edecff",
    color: theme.palette.primary.main,
  },
  "& small": { marginLeft: 30, marginTop: -10, fontSize: 13 },
  "@media (max-width: 700px)": { gap: 7, fontSize: 14, "& small": { marginTop: -5, fontSize: 12 } },
});

function PlanMark({ premium = false }: { premium?: boolean }) {
  return (
    <svg aria-hidden="true" width="46" height="46" viewBox="0 0 48 48">
      {premium ? (
        <>
          <path fill="#aaa0f8" d="M24 24 46 35 24 46 2 35Z" />
          <path fill="#8073ec" d="M24 13 46 24 24 35 2 24Z" stroke="white" strokeWidth="2" />
          <path fill="#594ad6" d="M24 2 46 13 24 24 2 13Z" stroke="white" strokeWidth="2" />
        </>
      ) : (
        <>
          <path fill="#c6c3ff" d="M24 3 43 12.5 24 22 5 12.5Z" />
          <path fill="#968eff" d="M4 15 23 24.5V45L4 35.5Z" />
          <path fill="#6759e7" d="M44 15 25 24.5V45L44 35.5Z" />
        </>
      )}
    </svg>
  );
}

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
      <PlanOptions className="plan-options" role="radiogroup" aria-label="Tarif">
        <PlanCard>
          <span className="plan-heading">
            <PlanMark />
            <b>Free</b>
            <Radio name="plan" value={SignUpPlan.value} defaultChecked required checkedIcon={<Selected />} />
          </span>
          <span className="price">
            <strong>Zdarma</strong>
          </span>
          <Benefits className="benefits">
            <span>
              <Check />1 subjekt
            </span>
            <span>
              <Check />5 kontaktů
            </span>
            <span>
              <Check />
              10 faktur ročně
            </span>
            <small>Vydané a přijaté dohromady</small>
          </Benefits>
        </PlanCard>
        <PlanCard>
          <span className="plan-heading">
            <PlanMark premium />
            <b>Premium</b>
            <span className="soon">Připravujeme</span>
            <Radio name="plan" value="premium" disabled />
          </span>
          <span className="price">
            <strong>200 Kč</strong> <small>za subjekt měsíčně</small>
          </span>
          <Benefits className="benefits">
            <span>
              <Check />
              Neomezený počet subjektů
            </span>
            <span>
              <Check />
              Neomezený počet kontaktů
            </span>
            <span>
              <Check />
              Neomezený počet faktur
            </span>
          </Benefits>
        </PlanCard>
      </PlanOptions>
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
