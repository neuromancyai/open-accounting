import { styled } from "@mui/material/styles";
import { Paper } from "@mui/material";
import { PageMain, Content } from "./layout.js";
import { border } from "./theme.js";

export const WizardMain = styled(PageMain)({
  justifyContent: "center",
  alignItems: "center",
  padding: "44px 0 64px",
  "@media (max-width: 600px)": { padding: "28px 0", justifyContent: "flex-start" },
});

export const Wizard = styled("div")({
  width: "min(540px, 100%)",
  '&[data-step="plan"]': { width: "min(1140px, 100%)" },
  "& .MuiStepper-root": { maxWidth: 540, margin: "0 auto 30px" },
  "& .MuiStep-root": { paddingInline: 2 },
  "& .MuiStepLabel-label.MuiStepLabel-alternativeLabel": { marginTop: 9, fontWeight: 550, textWrap: "balance" },
  "& .MuiStepIcon-root": { fontSize: 28 },
  "& .MuiStepConnector-root": { top: 14 },
  "& .MuiStepConnector-line": { borderColor: "#d6d9eb" },
  '&:is([data-step="profile"], [data-step="subject"]) .setup-panel': { paddingBottom: 18 },
  "@media (min-width: 601px)": {
    '&[data-step="subject"] .setup-panel': { paddingBottom: 28 },
    '&[data-step="profile"] .setup-panel': { paddingBlock: "48px 28px" },
  },
  '&:is([data-step="profile"], [data-step="subject"]) .setup-form': { gap: 10 },
  '&[data-step="regime"] .regime-form': {
    gap: 2,
    "& > :is(fieldset, .regime-fixed, .flat-tax)": { marginBottom: 18 },
    "& .MuiTextField-root + .expense-method": { marginTop: 10 },
    "& > .MuiAlert-root": { marginBottom: 10 },
  },
  "@media (max-width: 600px)": {
    "& .MuiStepper-root": { marginBottom: 22 },
    "& .MuiStepLabel-label.MuiStepLabel-alternativeLabel": { fontSize: 12 },
  },
});

export const SettingsContent = styled(Content)({
  overflow: "auto",
  "& .setup-panel": { margin: "0" },
  "& .setup-actions": { borderTop: border, paddingTop: 20, marginTop: 3 },
});

export const SetupPanel = styled(Paper)({
  "&.setup-wrap": { width: "min(640px, 100%)" },
  "&.MuiPaper-root": { padding: "36px 40px", borderRadius: 16, boxShadow: "0 12px 45px #19223708" },
  "& > .MuiAlert-root": { marginTop: 16 },
  "& h1": { fontSize: 29, fontWeight: 680, letterSpacing: "-0.04em", margin: "0 0 9px", lineHeight: 1.2 },
  "& p": { fontSize: 15, margin: 0, lineHeight: 1.6, color: "#54617b", overflowWrap: "anywhere" },
  "@media (max-width: 600px)": { "&.MuiPaper-root": { padding: "24px 18px" }, "& h1": { fontSize: 24 } },
});

export const SetupForm = styled("form")({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
  gap: 22,
  "& .MuiInputBase-root": { minHeight: 44 },
  "@media (max-width: 600px)": { gap: 18 },
});

export const FormActions = styled("div")({
  display: "flex",
  alignItems: "center",
  gap: 10,
  "& .MuiButton-root": { minHeight: 42 },
  "& .MuiButton-contained": { padding: "9px 22px" },
  "& .MuiButton-root:last-child": { marginLeft: "auto" },
  "@media (max-width: 600px)": { "& .MuiButton-contained": { padding: "8px 12px" }, gap: 4 },
});
