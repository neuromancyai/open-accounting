import type { ReactNode } from "react";
import AutoAwesome from "@mui/icons-material/AutoAwesomeRounded";
import Check from "@mui/icons-material/CheckRounded";
import { styled } from "@mui/material/styles";
import { theme } from "./theme.js";

type Plan = {
  id: "free" | "personal" | "enterprise";
  name: string;
  price: string;
  unit?: string;
  benefits: string[];
  agent: string;
  agentDetail: string;
};

export const plans: readonly Plan[] = [
  {
    id: "free",
    name: "Free",
    price: "Zdarma",
    benefits: ["1 subjekt", "5 kontaktů", "10 faktur ročně"],
    agent: "5 spuštění AI agenta",
    agentDetail: "Na vyzkoušení",
  },
  {
    id: "personal",
    name: "Personal",
    price: "200 Kč",
    unit: "za subjekt měsíčně",
    benefits: ["2 subjekty", "100 kontaktů", "100 faktur ročně na subjekt"],
    agent: "50 spuštění AI agenta měsíčně",
    agentDetail: "Menší modely, pomalejší zpracování",
  },
  {
    id: "enterprise",
    name: "Enterprise",
    price: "Na dotaz",
    benefits: ["Neomezený počet subjektů", "Neomezený počet kontaktů", "Neomezený počet faktur"],
    agent: "AI agenti bez omezení",
    agentDetail: "Přístup ke všem modelům",
  },
];

export const PlanGrid = styled("div")({
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: "clamp(14px, 1.65vw, 22px)",
  "@media (max-width: 900px)": { gridTemplateColumns: "minmax(0, 1fr)", gap: 14 },
});

export function PlanDetails({ plan, children }: { plan: Plan; children?: ReactNode }) {
  return (
    <>
      <Heading className="plan-heading">
        <PlanMark id={plan.id} />
        <b>{plan.name}</b>
        {plan.id !== "free" && <span className="soon">Připravujeme</span>}
        {children}
      </Heading>
      <Price className="price">
        <strong>{plan.price}</strong>
        {plan.unit && <small>{plan.unit}</small>}
      </Price>
      <Benefits className="benefits">
        {plan.benefits.map((benefit) => (
          <span key={benefit}>
            <Check />
            {benefit}
          </span>
        ))}
        <small>{plan.id === "enterprise" ? "Vydané i přijaté" : "Vydané a přijaté dohromady"}</small>
      </Benefits>
      <Agent className="agent">
        <AutoAwesome />
        <b>{plan.agent}</b>
        <small>{plan.agentDetail}</small>
      </Agent>
    </>
  );
}

const Heading = styled("span")({
  display: "flex",
  alignItems: "center",
  gap: 11,
  "& b": { fontSize: 20, fontWeight: 650, letterSpacing: "-0.03em" },
  "& .soon": {
    fontSize: 12,
    fontWeight: 600,
    color: "#58518a",
    background: "#edecfa",
    borderRadius: 20,
    padding: "4px 10px",
  },
  "@media (max-width: 1160px)": {
    gap: 8,
    "& b": { fontSize: 18 },
    "& > svg": { width: 36, height: 36 },
    "& .soon": { fontSize: 11, padding: "3px 7px" },
  },
});

const Price = styled("span")({
  display: "flex",
  alignItems: "baseline",
  gap: "4px 9px",
  flexWrap: "wrap",
  "& strong": { fontSize: 34, fontWeight: 680, letterSpacing: "-0.045em", lineHeight: 1.15 },
  "& small": { fontSize: 13 },
  "@media (max-width: 700px)": { "& strong": { fontSize: 27 } },
});

const Benefits = styled("span")({
  display: "grid",
  gap: 13,
  fontSize: 15,
  lineHeight: 1.4,
  "& > span": { display: "flex", gap: 10, alignItems: "center" },
  "& svg": {
    flexShrink: 0,
    fontSize: 20,
    padding: 2,
    borderRadius: "50%",
    background: "#edecff",
    color: theme.palette.primary.main,
  },
  "& small": { marginLeft: 30, marginTop: -10, fontSize: 13 },
  "@media (max-width: 1160px), (max-height: 750px)": {
    gap: 8,
    fontSize: 14,
    "& small": { marginTop: -6, fontSize: 12 },
  },
});

const Agent = styled("span")({
  display: "grid",
  gridTemplateColumns: "20px 1fr",
  gap: "3px 10px",
  alignItems: "center",
  borderTop: "1px solid #e6e5f5",
  paddingTop: 18,
  "& svg": { fontSize: 20, color: theme.palette.primary.main },
  "& b": { fontSize: 15, fontWeight: 600, lineHeight: 1.4 },
  "& small": { gridColumn: 2, fontSize: 13 },
  "@media (max-width: 1160px), (max-height: 750px)": {
    paddingTop: 12,
    "& b": { fontSize: 14 },
    "& small": { fontSize: 12 },
  },
});

function PlanMark({ id }: { id: Plan["id"] }) {
  return (
    <svg aria-hidden="true" width="46" height="46" viewBox="0 0 48 48">
      {id === "enterprise" ? (
        <>
          <path fill="#aaa0f8" d="M24 24 46 35 24 46 2 35Z" />
          <path fill="#8073ec" d="M24 13 46 24 24 35 2 24Z" stroke="white" strokeWidth="2" />
          <path fill="#594ad6" d="M24 2 46 13 24 24 2 13Z" stroke="white" strokeWidth="2" />
        </>
      ) : id === "personal" ? (
        <>
          <path fill="#9e94f3" d="M24 19 46 30 24 41 2 30Z" />
          <path fill="#594ad6" d="M24 6 46 17 24 28 2 17Z" stroke="white" strokeWidth="2" />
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
