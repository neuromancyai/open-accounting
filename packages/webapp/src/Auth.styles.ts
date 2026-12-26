import { styled } from "@mui/material/styles";
import { Paper } from "@mui/material";
import { PageMain } from "./layout.js";
import { theme, border } from "./theme.js";

export const AccountMain = styled(PageMain)({
  justifyContent: "center",
  alignItems: "center",
  padding: "44px 0 64px",
  "@media (max-width: 760px)": { padding: "24px 0" },
});

export const AccountPanel = styled(Paper)({
  "&.MuiPaper-root": {
    width: "min(440px, 100%)",
    padding: "28px 32px 32px",
    borderRadius: 16,
    boxShadow: "0 12px 45px #19223708",
  },
  "& > .MuiButton-root": { padding: "2px 6px", fontSize: 13, marginLeft: -4 },
  "& h1": { fontWeight: 680, letterSpacing: "-0.04em", fontSize: 32, lineHeight: 1.15, margin: "18px 0" },
  "& .account-alt": {
    marginTop: 22,
    borderTop: border,
    paddingTop: 20,
    textAlign: "center",
    color: theme.palette.text.secondary,
    fontSize: 14,
  },
  "& .account-alt a": { fontWeight: 600 },
  "& .auth-content p": { fontSize: 15 },
  "@media (max-width: 760px)": { "&.MuiPaper-root": { padding: 20 }, "& h1": { fontSize: 27 } },
});

export const AuthContent = styled("div")({
  "& .option": { display: "flex", alignItems: "center", gap: 12, justifyContent: "space-between", fontSize: 14 },
  display: "flex",
  flexDirection: "column",
  gap: 16,
  "& p": { margin: "0 0 4px", fontSize: 14, lineHeight: 1.55, color: "#4c5870", overflowWrap: "anywhere" },
  "& .MuiButton-contained": { padding: 10 },
  "& .codes": {
    display: "grid",
    gap: 4,
    textAlign: "center",
    background: "#f1f3fc",
    borderRadius: 8,
    padding: "15px 3px",
    fontSize: "clamp(10px, 3.55vw, 14px)",
  },
});

export const AuthFields = styled("form")({ display: "flex", flexDirection: "column", gap: 16 });
