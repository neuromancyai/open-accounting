import { memo, useEffect, useState, type ReactNode } from "react";
import { Button, GlobalStyles } from "@mui/material";
import { styled } from "@mui/material/styles";
import ArrowDown from "@mui/icons-material/ArrowDownward";
import ArrowUp from "@mui/icons-material/ArrowUpward";
import Arrow from "@mui/icons-material/ArrowForward";
import ArrowOutward from "@mui/icons-material/ArrowOutwardRounded";
import Server from "@mui/icons-material/DnsOutlined";
import GitHub from "@mui/icons-material/GitHub";
import { Link } from "react-router";
import { theme } from "./theme.js";
import { DocumentFlow } from "./DocumentFlow.js";
import { CollaborationScene } from "./CollaborationScene.js";
import { IntegrationExample } from "./IntegrationExample.js";
import { PlanDetails, PlanGrid, plans } from "./PlanDetails.js";
import { createWheelStepper, nextSectionStop } from "./landingScroll.js";

const sections = {
  uvod: "Úvod",
  doklady: "Doklady",
  spoluprace: "Spolupráce s AI",
  propojeni: "Propojení",
  tarify: "Tarify",
  zapati: "Zápatí",
};
const sectionIds = Object.keys(sections) as (keyof typeof sections)[];

const scroll = (
  <GlobalStyles
    styles={{
      "html:has([data-landing]):not([data-section-motion])": { scrollSnapType: "y mandatory" },
    }}
  />
);

export function createSectionScroll() {
  let destination: number | undefined;
  let frame: number | undefined;
  let onFinish: (() => void) | undefined;

  function cancel() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    destination = undefined;
    document.documentElement.removeAttribute("data-section-motion");
  }

  // Native smooth scrolls can finish out of order or stop between anchors when
  // reversed within a frame. Only the latest request may write the next position.
  function move(top: number) {
    if (frame !== undefined) cancelAnimationFrame(frame);
    const from = window.scrollY;
    const distance = top - from;
    const duration = Math.min(460, 340 * Math.sqrt(Math.abs(distance) / window.innerHeight));
    const start = performance.now();
    destination = top;

    function finish() {
      window.scrollTo({ top, behavior: "instant" });
      cancel();
      onFinish?.();
    }

    if (Math.abs(distance) < 1 || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finish();
      return;
    }

    // Leave native snapping enabled for touch, focus changes and the scrollbar
    // except while driving the intermediate frames of a section transition.
    document.documentElement.setAttribute("data-section-motion", "");
    function animate(now: number) {
      const t = Math.max(0, (now - start) / duration);
      if (t >= 1) return finish();
      window.scrollTo({ top: from + distance * (1 - (1 - t) ** 3), behavior: "instant" });
      frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
  }

  // The compact footer snaps to the bottom edge. Its top can never reach the
  // top of the viewport, so use the last reachable position for navigation.
  function scrollEnd() {
    const root = document.documentElement;
    return root.scrollHeight - root.clientHeight;
  }

  function showSection(id: keyof typeof sections) {
    const panel = document.getElementById(id)!;
    move(Math.min(window.scrollY + panel.getBoundingClientRect().top, scrollEnd()));
  }

  function step(panels: HTMLElement[], down: boolean) {
    const y = window.scrollY;
    const height = document.documentElement.clientHeight;
    const end = scrollEnd();
    const stops = panels.flatMap((panel) => {
      const rect = panel.getBoundingClientRect();
      // Leave room to read the bottom of tall sections on short or zoomed screens.
      return rect.height > height + 24 ? [y + rect.top, y + rect.bottom - height] : [Math.min(y + rect.top, end)];
    });
    const next = nextSectionStop(stops, y, destination, down);
    if (next === undefined) return;
    const start = down ? Math.max(y, destination ?? y) : Math.min(y, destination ?? y);
    const distance = next - start;
    move(Math.abs(distance) > height + 24 ? start + Math.sign(distance) * height * 0.85 : next);
  }

  function bind(onActive: (id: string) => void) {
    const panels = sectionIds.map((id) => document.getElementById(id)!);
    const wheelStep = createWheelStepper();

    function wheel(event: WheelEvent) {
      if (
        event.defaultPrevented ||
        !event.cancelable ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        Math.abs(event.deltaX) >= Math.abs(event.deltaY) ||
        (window.visualViewport?.scale ?? 1) > 1
      )
        return;

      event.preventDefault();
      const delta = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY : event.deltaY * 16;
      const direction = wheelStep(delta, event.timeStamp, destination !== undefined);
      if (direction) step(panels, direction > 0);
    }

    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (["Tab", "Home", "End"].includes(event.key)) return cancel();
      if (
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.closest("input, textarea, select, [role=slider]"))
      )
        return;
      const space = event.key === " ";
      if (space && event.target instanceof Element && event.target.closest("button, [role=button]")) return;
      const down = event.key === "ArrowDown" || event.key === "PageDown" || (space && !event.shiftKey);
      if (!down && event.key !== "ArrowUp" && event.key !== "PageUp" && !space) return;
      event.preventDefault();
      if (!event.repeat) step(panels, down);
    }

    function settled() {
      if (destination !== undefined) return;
      const next =
        window.scrollY >= scrollEnd() - 1
          ? panels.at(-1)
          : panels.find((panel) => panel.getBoundingClientRect().bottom > window.innerHeight / 2);
      if (!next) return;
      onActive(next.id);
      if (!next.contains(document.activeElement)) next.focus({ preventScroll: true });
    }

    let timer: number | undefined;
    function waitForScrollEnd() {
      window.clearTimeout(timer);
      if (destination === undefined) timer = window.setTimeout(settled, 100);
    }

    onFinish = settled;
    const listeners = new AbortController();
    const { signal } = listeners;
    window.addEventListener("wheel", wheel, { passive: false, signal });
    window.addEventListener("keydown", keydown, { signal });
    window.addEventListener("pointerdown", cancel, { signal });
    window.addEventListener("resize", cancel, { signal });
    if ("onscrollend" in document) document.addEventListener("scrollend", settled, { signal });
    else window.addEventListener("scroll", waitForScrollEnd, { signal });
    return () => {
      listeners.abort();
      window.clearTimeout(timer);
      onFinish = undefined;
      cancel();
    };
  }

  return { showSection, bind };
}

type SectionScroll = ReturnType<typeof createSectionScroll>;

export const SectionNavigation = memo(function SectionNavigation({ navigation }: { navigation: SectionScroll }) {
  const [active, setActive] = useState("uvod");
  useEffect(() => {
    // Keep the landing position local to this visit, even on browser Back.
    history.scrollRestoration = "manual";
    const unbind = navigation.bind(setActive);
    return () => {
      unbind();
      history.scrollRestoration = "auto";
      window.scrollTo({ top: 0, behavior: "instant" });
    };
  }, [navigation]);
  return (
    <>
      {scroll}
      <Progress aria-label="Sekce stránky" data-dark={active === "spoluprace"}>
        {sectionIds.map((id) => (
          <button
            type="button"
            key={id}
            onClick={() => navigation.showSection(id)}
            aria-controls={id}
            aria-label={sections[id]}
            aria-current={active === id ? "location" : undefined}
          >
            <span>{sections[id]}</span>
          </button>
        ))}
      </Progress>
    </>
  );
});

const Progress = styled("nav")({
  position: "fixed",
  right: "1.45vw",
  top: "50%",
  transform: "translateY(-50%)",
  zIndex: 3,
  display: "grid",
  color: "#584ad6",
  '&[data-dark="true"]': { color: "#c8bcff" },
  "& button": {
    background: "none",
    border: 0,
    padding: 0,
    cursor: "pointer",
    font: "inherit",
    display: "grid",
    placeItems: "center",
    height: 32,
    width: 32,
    color: "inherit",
    position: "relative",
    borderRadius: 8,
  },
  "& button::after": { content: '""', width: 7, height: 7, borderRadius: 6, background: "currentColor", opacity: 0.32 },
  "& button:hover::after": { opacity: 0.75 },
  "& button[aria-current]::after": { height: 20, opacity: 1 },
  "& span": {
    position: "absolute",
    whiteSpace: "nowrap",
    right: 32,
    padding: "6px 12px",
    fontSize: 13,
    fontWeight: 550,
    color: "white",
    background: "#242542",
    borderRadius: 7,
    display: "none",
  },
  "& button:hover span, & button:focus-visible span": { display: "block" },
  "@media(max-width:940px),(max-height:639px)": { display: "none" },
});

export function Features({ footer, showSection }: { footer: ReactNode; showSection: SectionScroll["showSection"] }) {
  return (
    <>
      <Feature id="doklady" aria-labelledby="documents-title" tabIndex={-1}>
        <div className="spread">
          <div className="copy">
            <div className="kicker">
              <span>01</span> Propojené doklady
            </div>
            <h2 id="documents-title">
              Od objednávky <em>po fakturu</em>
            </h2>
            <p>Jedna objednávka, dvě dodávky a dvě faktury. Vyberte doklad a zjistěte, kdo ho vytvořil nebo upravil.</p>
            <button type="button" className="next" aria-controls="spoluprace" onClick={() => showSection("spoluprace")}>
              <ArrowDown /> Spolupráce s AI
            </button>
          </div>
          <DocumentFlow />
        </div>
      </Feature>
      <Feature id="spoluprace" aria-labelledby="collaboration-title" tabIndex={-1} className="night">
        <div className="spread">
          <div className="copy">
            <div className="kicker">
              <span>02</span> Spolupráce s AI
            </div>
            <h2 id="collaboration-title">
              Lidé a AI <em>v jednom týmu</em>
            </h2>
            <p>
              Zadáte úkol, přiložíte doklady a váš AI agent navrhne změny. Vy nebo vaše účetní je můžete zkontrolovat,
              vrátit k doplnění nebo potvrdit.
            </p>
            <button type="button" className="next" aria-controls="propojeni" onClick={() => showSection("propojeni")}>
              <ArrowDown /> Propojení s dalšími systémy
            </button>
          </div>
          <CollaborationScene />
        </div>
      </Feature>
      <Feature id="propojeni" aria-labelledby="connections-title" tabIndex={-1} className="connections">
        <div className="spread">
          <div className="copy">
            <div className="kicker">
              <span>03</span> Otevřené rozhraní
            </div>
            <h2 id="connections-title">
              Vaše data, <em>vaše nástroje</em>
            </h2>
            <p>
              Přes API propojíte účetnictví s vlastní aplikací. Ze systému POHODA můžete načíst hlavičky faktur a
              objednávek ve formátu XML.
            </p>
            <div className="planned">
              <span>Připravujeme</span> MCP <i /> Money S3
            </div>
            <button type="button" className="next" aria-controls="tarify" onClick={() => showSection("tarify")}>
              <ArrowDown /> Tarify
            </button>
          </div>
          <IntegrationExample />
        </div>
      </Feature>
      <Feature id="tarify" aria-labelledby="plans-title" tabIndex={-1} className="pricing">
        <Pricing>
          <div className="kicker">
            <span>04</span> Ceník
          </div>
          <h2 id="plans-title">
            Vyberte si <em>tarif</em>
          </h2>
          <PlanGrid className="plans">
            {plans.map((plan) => (
              <Offer key={plan.id} className={plan.id} aria-label={plan.name}>
                <PlanDetails plan={plan} />
                <Button component={Link} to="/sign-up" variant="contained" endIcon={<Arrow />} size="large" fullWidth>
                  {plan.id === "free" ? "Začít zdarma" : `Vybrat ${plan.name}`}
                </Button>
              </Offer>
            ))}
          </PlanGrid>
          <SelfHost className="self-host" aria-labelledby="self-host-title">
            <Server />
            <div>
              <h3 id="self-host-title">Vlastní server</h3>
              <p>Celý systém Open Accounting včetně API a databáze můžete provozovat u sebe.</p>
            </div>
            <Button
              variant="outlined"
              href="https://github.com/neuromancyai/open-accounting#start"
              target="_blank"
              rel="noopener noreferrer"
              startIcon={<GitHub />}
              endIcon={<ArrowOutward />}
            >
              Návod na GitHubu
            </Button>
          </SelfHost>
        </Pricing>
      </Feature>
      <FooterSection id="zapati" className="compact" aria-label={sections.zapati} tabIndex={-1}>
        <div className="footer-row">
          {footer}
          <Button type="button" aria-controls="uvod" onClick={() => showSection("uvod")} endIcon={<ArrowUp />}>
            Zpět nahoru
          </Button>
        </div>
      </FooterSection>
    </>
  );
}

const Feature = styled("section")({
  position: "relative",
  display: "flex",
  flexDirection: "column",
  isolation: "isolate",
  overflow: "clip",
  padding: "0 7vw",
  background: "radial-gradient(ellipse at 78% 50%, #e1e2ff85,transparent 58%),linear-gradient(145deg,#f3f5ff,#f9faff)",
  "--accent": theme.palette.primary.main,
  "--muted": "#54617b",
  "& .spread": {
    display: "grid",
    gridTemplateColumns: "minmax(0, .85fr) minmax(0, 1.15fr)",
    alignItems: "center",
    gap: "clamp(28px,5vw,84px)",
    margin: "auto",
    width: "100%",
    maxWidth: 1180,
    paddingBlock: "clamp(54px,8svh,110px)",
  },
  "& .kicker": {
    display: "flex",
    alignItems: "center",
    fontSize: 14,
    letterSpacing: ".025em",
    fontWeight: 650,
    marginBottom: 22,
    color: "var(--accent)",
  },
  "& .kicker span": { display: "flex", alignItems: "center", fontVariantNumeric: "tabular-nums" },
  "& .kicker span::after": {
    content: '""',
    width: 34,
    height: 1,
    background: "currentColor",
    opacity: 0.6,
    marginInline: 12,
  },
  "& h2": {
    color: "inherit",
    fontSize: "clamp(38px, 4.3vw, 63px)",
    letterSpacing: "-.055em",
    lineHeight: 1.08,
    fontWeight: 690,
    margin: 0,
    textWrap: "balance",
  },
  "& h2 em": { display: "block", fontStyle: "normal", color: "var(--accent)" },
  "& .copy > p": {
    fontSize: "clamp(17px, 1.35vw, 20px)",
    lineHeight: 1.65,
    color: "var(--muted)",
    margin: "24px 0 0",
    maxWidth: 456,
    textWrap: "pretty",
  },
  "& .next": {
    background: "none",
    border: 0,
    padding: 0,
    cursor: "pointer",
    font: "inherit",
    display: "inline-flex",
    alignItems: "center",
    fontWeight: 600,
    fontSize: 15,
    gap: 9,
    lineHeight: "44px",
    color: "var(--accent)",
    marginTop: 26,
  },
  "& .next:hover": { textDecoration: "underline" },
  "& .next svg": { fontSize: 18 },
  "&.night": {
    color: "#f8f8ff",
    "--accent": "#afa4ff",
    "--muted": "#c3c6e2",
    background:
      "radial-gradient(ellipse at 24% 54%, #38317588, transparent 53%),radial-gradient(ellipse at 94% 130%, #34357677, transparent 50%),#131632",
  },
  "&.night .spread": { gridTemplateColumns: "minmax(0,1.15fr) minmax(0,.85fr)" },
  "&.night .copy": { gridArea: "1/2" },
  "&.connections": { background: "radial-gradient(ellipse at 75% 65%, #e9eaff,transparent 55%),#fbfcff" },
  "&.pricing": {
    background: "radial-gradient(ellipse at 50% 65%, #e5e3ff, transparent 70%), #f8f9ff",
    "& .kicker": { justifyContent: "center", marginBottom: 12 },
    "& h2 em": { display: "inline" },
  },
  "& .planned": {
    fontSize: 15,
    fontWeight: 650,
    marginTop: 22,
    display: "flex",
    alignItems: "center",
    gap: 12,
    flexWrap: "wrap",
    color: "#535b78",
  },
  "& .planned span": {
    fontSize: 13,
    color: "#6252c4",
    background: "#efedff",
    fontWeight: 600,
    borderRadius: 6,
    padding: "3px 8px",
  },
  "& .planned i": { width: 4, height: 4, background: "#9b9fb7", borderRadius: 5 },
  "@media(min-width:761px) and (max-height:750px)": {
    "& .spread": { paddingBlock: "5svh" },
  },
  "@media(max-width:940px)": {
    padding: "0 5vw",
    "& .spread": { gap: 26 },
  },
  "@media(max-width:760px)": {
    "& .spread, &.night .spread": {
      gridTemplateColumns: "minmax(0,1fr)",
      maxWidth: 520,
      gap: 30,
      paddingBlock: "clamp(34px,5svh,60px)",
    },
    "&.night .copy": { gridArea: "auto" },
    "& .kicker": { fontSize: 13, marginBottom: 14 },
    "& h2": { fontSize: "clamp(32px,9vw,49px)" },
    "& .copy > p": { fontSize: 16, lineHeight: 1.55, marginTop: 16 },
    "& .copy > .next": { display: "none" },
    "& .planned": { fontSize: 14, marginTop: 16, gap: 9 },
  },
});

const FooterSection = styled("section")({
  padding: "0 7vw",
  background: "#fff",
  borderTop: "1px solid #e4e6f4",
  "& .footer-row": {
    maxWidth: 1140,
    margin: "0 auto",
    paddingBlock: 22,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    flexWrap: "wrap",
  },
  "& .launch-foot": { width: "auto", margin: 0, borderTop: 0, minHeight: 0, padding: 0 },
  "& .MuiButton-root": { minHeight: 44, borderRadius: 24, padding: "5px 6px 5px 14px" },
  "& .MuiButton-endIcon": {
    margin: "0 0 0 10px",
    borderRadius: "50%",
    background: "#eeedff",
    padding: 8,
    "& svg": { fontSize: 18 },
  },
  "@media(max-width:940px)": { paddingInline: "5vw" },
  "@media(max-width:900px)": {
    "& .footer-row": { maxWidth: 440, paddingBlock: 12 },
    "& .MuiButton-root": { fontSize: 13, paddingLeft: 8 },
  },
});

const Pricing = styled("div")({
  margin: "auto",
  width: "100%",
  maxWidth: 1140,
  paddingBlock: "clamp(16px, 3svh, 48px)",
  "& h2": { textAlign: "center" },
  "& .plans": { marginTop: "clamp(28px, 5svh, 52px)" },
  "@media (max-height: 800px)": {
    paddingBlock: 16,
    "& h2": { fontSize: "clamp(32px, 4vw, 46px)" },
    "& .plans": { marginTop: 24 },
  },
  "@media (max-width: 900px)": {
    maxWidth: 440,
    paddingBlock: 24,
    "& .plans": { marginTop: 20 },
  },
});

const Offer = styled("article")({
  display: "flex",
  flexDirection: "column",
  gap: 21,
  padding: "clamp(18px, 2.2vw, 30px)",
  borderRadius: 22,
  border: "1px solid #dfe1f6",
  boxShadow: "0 16px 44px #2b246311",
  background: "#fff",
  "& .soon": { marginLeft: "auto" },
  "& .price strong": { fontSize: "clamp(34px, 3vw, 41px)" },
  "& .price small": { fontSize: 14 },
  "& .agent": { flexGrow: 1, alignContent: "start" },
  "& .MuiButton-root": { paddingBlock: 12, borderRadius: 11 },
  "&.personal": {
    background: "linear-gradient(150deg, #f1efff, white 70%)",
    borderColor: "#b9b3f6",
    "& .soon": { color: "#5146af", background: "#e5e2ff" },
  },
  "&.enterprise": {
    position: "relative",
    isolation: "isolate",
    color: "#fff",
    background: "radial-gradient(ellipse at 105% -10%, #6252d6, transparent 64%), #1e2048",
    borderColor: "transparent",
    "&::before": {
      content: '""',
      position: "absolute",
      inset: 0,
      borderRadius: "inherit",
      zIndex: -1,
      background:
        "repeating-radial-gradient(ellipse 75% 90% at 120% -30%, transparent 0 11px, #d7cdff40 12px, transparent 13px)",
      maskImage: "linear-gradient(45deg, transparent 55%, black)",
    },
    "& .soon": { background: "#40378e", color: "#efedff" },
    "& small": { color: "#d1cef7" },
    "& .agent": { borderColor: "#ffffff38" },
    "& .agent svg": { color: "#c5bdff" },
    "& .benefits svg": { background: "#454182", color: "#d6ceff" },
    "& .MuiButton-root": { background: "#fff", color: "#493cc8" },
    "& .MuiButton-root:hover": { background: "#edebff" },
  },
  "@media (max-height: 800px), (max-width: 1160px)": {
    gap: 16,
    padding: "20px clamp(16px, 1.9vw, 24px)",
    "& .price strong": { fontSize: 34 },
    "& .price small": { fontSize: 13 },
  },
  "@media (max-width: 900px)": {
    gap: 12,
    padding: "17px 20px 20px",
    borderRadius: 17,
    "& .price strong": { fontSize: 28 },
    "& .MuiButton-root": { paddingBlock: 9 },
  },
});

const SelfHost = styled("article")({
  display: "grid",
  gridTemplateColumns: "auto 1fr auto",
  alignItems: "center",
  gap: 18,
  marginTop: "clamp(14px, 1.65vw, 22px)",
  padding: "20px clamp(18px, 2.2vw, 30px)",
  border: "1px solid #cfd2e9",
  borderRadius: 20,
  color: "#424d68",
  "& > svg": { fontSize: 28, color: "#737d9c" },
  "& h3": { margin: 0, fontSize: 19, fontWeight: 600, letterSpacing: "-.025em" },
  "& p": { margin: "2px 0 0", color: "var(--muted)", fontSize: 15 },
  "& .MuiButton-root": {
    minHeight: 44,
    borderRadius: 11,
    borderColor: "#c5cae2",
    color: "inherit",
  },
  "& .MuiButton-root:hover": { background: "#f6f5ff", borderColor: "var(--accent)" },
  "& .MuiButton-endIcon svg": { fontSize: 17 },
  "@media (max-height: 800px), (max-width: 1160px)": {
    marginTop: 16,
    paddingBlock: 13,
    gap: 14,
    "& h3": { fontSize: 18 },
    "& p": { fontSize: 14 },
  },
  "@media (max-width: 900px)": {
    gridTemplateColumns: "auto 1fr",
    padding: "17px 20px 20px",
    borderRadius: 17,
    marginTop: 14,
    "& > svg": { fontSize: 24 },
    "& div": { display: "contents" },
    "& p, & .MuiButton-root": { gridColumn: "1 / -1", margin: 0 },
  },
});
