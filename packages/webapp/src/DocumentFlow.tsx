import { useState } from "react";
import { styled } from "@mui/material/styles";
import Order from "@mui/icons-material/Inventory2Outlined";
import Delivery from "@mui/icons-material/LocalShippingOutlined";
import Invoice from "@mui/icons-material/ReceiptLongOutlined";
import Correction from "@mui/icons-material/DriveFileRenameOutline";
import Payment from "@mui/icons-material/AccountBalanceOutlined";
import History from "@mui/icons-material/History";

const documents = [
  {
    title: "Objednávka",
    label: "100 ks",
    number: "OBJ-026",
    Icon: Order,
    event: "Petra přijala objednávku na 100 krabic po 100 Kč a rozdělila ji do dvou dodávek.",
  },
  {
    title: "Dodací list",
    label: "60 ks",
    number: "DL-031",
    Icon: Delivery,
    event: "Tomáš odeslal prvních 60 krabic. Z objednávky zbývá dodat ještě 40 kusů.",
  },
  {
    title: "Dodací list",
    label: "40 ks",
    number: "DL-032",
    Icon: Delivery,
    event: "Tomáš opravil číslo dodacího listu z DL-023 na DL-032 a přiložil podepsanou kopii.",
  },
  {
    title: "Faktura",
    label: "6 000 Kč",
    number: "FV-041",
    Icon: Invoice,
    event: "Petra vystavila fakturu za první dodávku. I po pozdější opravě je vidět původní částka 6 000 Kč.",
  },
  {
    title: "Faktura",
    label: "4 000 Kč",
    number: "FV-042",
    Icon: Invoice,
    event: "Petra vyfakturovala zbývajících 40 krabic. Obě faktury vedou ke stejné objednávce.",
  },
  {
    title: "Opravný doklad",
    label: "−600 Kč",
    number: "OD-003",
    Icon: Correction,
    event: "Zákazník vrátil šest poškozených krabic. Petra vystavila opravný doklad k faktuře FV-041.",
  },
  {
    title: "Úhrada",
    label: "4 000 Kč",
    number: "BU-086",
    Icon: Payment,
    event: "Jana přiřadila bankovní úhradu k faktuře FV-042. Druhá dodávka je zaplacená.",
  },
];

const paths = [
  "M300 94 C300 130 150 100 150 136",
  "M300 94 C300 130 450 100 450 136",
  "M150 229 V271",
  "M450 229 V271",
  "M150 364 V406",
  "M450 364 V406",
];

export function DocumentFlow() {
  const [selected, select] = useState(0);
  const current = documents[selected];
  return (
    <Flow aria-label="Příklad objednávky se dvěma dodávkami" role="group">
      <div className="network">
        <svg aria-hidden="true" viewBox="0 0 600 500" preserveAspectRatio="none">
          {paths.map((d, i) => (
            <path
              key={d}
              d={d}
              vectorEffect="non-scaling-stroke"
              className={selected === 0 || (selected - 1) % 2 === i % 2 ? "connected" : ""}
            />
          ))}
        </svg>
        {documents.map(({ title, label, Icon, number }, i) => (
          <button
            key={number}
            type="button"
            className="document"
            aria-pressed={selected === i}
            onClick={() => select(i)}
          >
            <span className="symbol">
              <Icon />
            </span>
            <span>
              <b>{title}</b>
              <small>
                {number}
                <span> · </span>
                {label}
              </small>
            </span>
          </button>
        ))}
      </div>
      <div className="record" aria-live="polite" aria-atomic="true">
        <History fontSize="small" />
        <div>
          <b>Historie dokladu · {current.number}</b>
          <p>{current.event}</p>
        </div>
      </div>
    </Flow>
  );
}

const Flow = styled("div")({
  width: "100%",
  maxWidth: 600,
  "@media (min-width: 761px)": { maxWidth: "clamp(410px, 85svh, 600px)" },
  justifySelf: "center",
  position: "relative",
  isolation: "isolate",
  containerType: "inline-size",
  "&::before": {
    content: '""',
    position: "absolute",
    inset: "-16% 0 4%",
    backgroundImage: "radial-gradient(#a7acce 1px, transparent 1.25px)",
    backgroundSize: "19px 19px",
    maskImage: "radial-gradient(ellipse,#000 5%,transparent 73%)",
    zIndex: -1,
  },
  "& .network": {
    display: "grid",
    position: "relative",
    gridTemplateColumns: "1fr 1fr",
    gridTemplateRows: "repeat(4,19%)",
    alignContent: "space-between",
    justifyItems: "center",
    width: "100%",
    height: "max(334px,83.333cqi)",
  },
  "& .network>svg": {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    zIndex: -1,
    fill: "none",
    stroke: "#c5c6e1",
    strokeWidth: 2,
  },
  "& path.connected": { stroke: "#9589ee" },
  "& .document": {
    position: "relative",
    font: "inherit",
    background: "#ffffff",
    display: "flex",
    alignItems: "center",
    textAlign: "left",
    justifyContent: "flex-start",
    gap: "2.4cqi",
    padding: "0 3.4cqi",
    width: "88%",
    border: "1px solid #dfe1f0",
    borderRadius: "clamp(11px, 2.8cqi, 18px)",
    color: "#192237",
    cursor: "pointer",
    boxShadow: "0 8px 22px #3a36740a, 0 2px 3px #312c6706",
    "&:nth-of-type(1)": { gridColumn: "1/-1", width: "44%" },
    "&:nth-of-type(2), &:nth-of-type(3)": { "--icon": "#246ca6", "--tint": "#e7f4ff" },
    "&:nth-of-type(6)": { "--icon": "#af5615", "--tint": "#fff0dd" },
    "&:nth-of-type(7)": { "--icon": "#147457", "--tint": "#dff8ef" },
    "&:hover": { borderColor: "#9185eb" },
    "&[aria-pressed=true]": {
      color: "white",
      background: "linear-gradient(112deg,#4c3ed3,#6b5aeb)",
      borderColor: "#5949de",
      boxShadow: "0 8px 24px #4234be30",
      "--icon": "white",
      "--tint": "#ffffff27",
      "& small": { color: "#eeecff" },
    },
    "&:focus-visible": { outline: "3px solid #8e80ea", outlineOffset: 3 },
    "& b": {
      display: "block",
      fontSize: "clamp(12px,3.05cqi,18px)",
      fontWeight: 650,
      letterSpacing: "-.025em",
      lineHeight: 1.2,
    },
    "& small": {
      fontSize: "clamp(10px,2.4cqi,14px)",
      color: "#657390",
      display: "block",
      marginTop: 4,
      fontVariantNumeric: "tabular-nums",
    },
    "&::before,&::after": {
      content: '""',
      position: "absolute",
      left: "50%",
      transform: "translateX(-50%)",
      background: "white",
      border: "2px solid #9589ee",
      width: 9,
      height: 9,
      borderRadius: "50%",
    },
    "&::before": { top: -5 },
    "&::after": { bottom: -5 },
    "&:first-of-type::before,&:nth-of-type(n+6)::after": { display: "none" },
  },
  "& .symbol": {
    display: "grid",
    placeItems: "center",
    background: "var(--tint,#efecff)",
    color: "var(--icon,#6254dd)",
    height: "8cqi",
    width: "8cqi",
    flexShrink: 0,
    borderRadius: "2cqi",
    "& svg": { fontSize: "4.6cqi" },
  },
  "& .record": {
    display: "flex",
    alignItems: "start",
    gap: 10,
    margin: "clamp(18px,4cqi,28px) 3% 0",
    fontSize: "clamp(13px,2.5cqi,15px)",
    minHeight: "6.2em",
    color: "#5146c7",
    "& p": { color: "#536081", lineHeight: 1.5, margin: "4px 0 0" },
  },
  "@container (max-width:455px)": {
    "& .document": { padding: "0 2cqi", width: "94%", gap: "1.6cqi", "&:nth-of-type(1)": { width: "47%" } },
    "& .symbol": { width: "7.8cqi", height: "7.8cqi" },
    "& .record": { minHeight: "7.2em" },
  },
  "@container (max-width:345px)": {
    "& .document small>span": { display: "block", height: 0, overflow: "hidden" },
    "& .document small": { lineHeight: 1.2, marginTop: 2 },
  },
});
