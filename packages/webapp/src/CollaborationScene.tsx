import { memo, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { useMediaQuery } from "@mui/material";
import { styled } from "@mui/material/styles";

const Stage = styled("div")({
  width: "100%",
  minWidth: 0,
  "& > svg": { width: "100%", height: "auto", display: "block", overflow: "visible" },
  "& text": { fontSize: 19, fontWeight: 600, letterSpacing: "-.015em", fill: "#eeeefe", textAnchor: "middle" },
  "& .task-name": { fontSize: 23, fontWeight: 650, letterSpacing: "-.025em", fill: "#fff" },
  "@media(max-width: 1000px)": {
    "& text": { fontSize: 24 },
    "& .task-name": { fontSize: 27 },
  },
});

const violet = "#bbabff";
const blue = "#86d4ff";
const mint = "#65f5d2";

// The five curved tracks start and finish at the edges of the illustrations.
// All motion shares one SVG clock, including the response at each destination.
const tracks = {
  assign: { d: "M157 111 C207 111 218 143 257 175", color: violet, start: 0.15, end: 1.5 },
  attach: { d: "M152 341 C169 300 143 257 245 244", color: blue, start: 1.35, end: 2.7 },
  process: { d: "M353 175 C392 143 403 111 453 111", color: mint, start: 2.85, end: 4.1 },
  propose: { d: "M539 130 C620 165 620 310 539 343", color: mint, start: 4.8, end: 6.7 },
  approve: { d: "M458 341 C441 300 467 257 365 244", color: violet, start: 7.1, end: 8.35 },
} as const;
type Track = keyof typeof tracks;

const duration = 10;
const loop = { dur: duration + "s", repeatCount: "indefinite" };
function phase(start: number, ...offsets: number[]) {
  return {
    ...loop,
    // A negative begin also lets a pulse span the end of one loop and the start of the next.
    begin: start - duration + "s",
    keyTimes: [0, ...offsets.map((t) => t / duration), 1].join(";"),
  };
}

function Paints({ id }: { id: string }) {
  return (
    <defs>
      {[violet, blue, mint, "#7652ff"].map((color) => (
        <radialGradient key={color} id={id + color.slice(1)}>
          <stop stopColor={color} />
          <stop offset=".28" stopColor={color} stopOpacity=".55" />
          <stop offset=".65" stopColor={color} stopOpacity=".12" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </radialGradient>
      ))}
      {[
        ["rim", "#ffffff", "#ffffff14", "#ffffff94"],
        ["purple", "#e7deff", "#b2a1ff", "#8d77f9"],
        ["peach", "#fff1dc", "#ffc9a2", "#fc9c87"],
        ["skin", "#ffe4c1", "#ffbe99", "#f59a81"],
        ["hair", "#9d5346", "#6e3137", "#401e33"],
        ["dark", "#544161", "#342c4d", "#191936"],
        ["paper", "#ffffff", "#e7f5ff", "#afdcff"],
        ["turquoise", "#c5fff3", "#5aefcd", "#13b7ad"],
        ["glass", "#4b5288", "#222b50", "#171b38"],
      ].map(([name, light, mid, deep]) => (
        <linearGradient key={name} id={id + name} x1=".2" y1="0" x2=".8" y2="1">
          <stop stopColor={light} />
          <stop offset=".55" stopColor={mid} />
          <stop offset="1" stopColor={deep} />
        </linearGradient>
      ))}
      <radialGradient id={id + "core"} cx=".37" cy=".2" r=".82">
        <stop stopColor="#b9afff" />
        <stop offset=".56" stopColor="#8366fc" />
        <stop offset=".9" stopColor="#5938d7" />
        <stop offset="1" stopColor="#7757fa" />
      </radialGradient>
      <clipPath id={id + "portrait"}><circle r="39" /></clipPath>
    </defs>
  );
}

function glow(id: string, color: string) {
  return `url(#${id}${color.slice(1)})`;
}

const star = "M0 -10 Q1 -1 9 0 Q1 1 0 10 Q-1 1 -9 0 Q-1 -1 0 -10";

function Spark({ x, y, size, start }: { x: number; y: number; size: number; start: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size / 10})`}>
      <path d={star} fill="#e1ddff">
        <animate attributeName="opacity" values=".4;1;.4" dur="5s" begin={-start + "s"} repeatCount="indefinite" />
      </path>
    </g>
  );
}

function Orbits({ id }: { id: string }) {
  return (
    <g transform="translate(305 222)">
      <circle r="217" fill={glow(id, "#7652ff")} opacity=".44" />
      <g fill="none" stroke="#b3a5ff">
        <circle r="165" strokeOpacity=".15" strokeDasharray="1 7" strokeLinecap="round" />
        <circle r="210" strokeOpacity=".13" />
        <circle r="227" strokeOpacity=".23" strokeDasharray="1 10" strokeLinecap="round" />
      </g>
      <g fill="#c6bdff">
        <circle cx="-103" cy="-183" r="3" opacity=".8" />
        <circle cx="156" cy="-167" r="2" opacity=".6" />
        <circle cx="93" cy="189" r="3" opacity=".8" />
        <circle cx="-175" cy="84" r="2" opacity=".6" />
        <circle cx="-247" cy="-26" r="2" opacity=".65" />
        <circle cx="227" cy="46" r="2" opacity=".6" />
        <circle cx="-100" cy="210" r="2" opacity=".7" />
      </g>
      <Spark x={-69} y={-134} size={6} start={2} />
      <Spark x={93} y={-174} size={9} start={3} />
      <Spark x={-224} y={29} size={8} start={0} />
      <Spark x={201} y={12} size={6} start={1} />
      <Spark x={-35} y={162} size={6} start={4} />
    </g>
  );
}

function Signal({ id, step }: { id: string; step: Track }) {
  const { d, color, start, end } = tracks[step];
  const paper = step === "attach" || step === "propose";
  const travelTime = end - start;
  const travel = {
    ...phase(start, travelTime),
    calcMode: "spline",
    keySplines: ".36 .02 .56 .98;0 0 1 1",
  };
  return (
    <g fill="none" stroke={color} strokeLinecap="round">
      <path d={d} strokeWidth="7" opacity=".06" />
      <path d={d} strokeWidth="1.8" opacity=".58">
        <animate attributeName="stroke" values={`${color};${mint};${mint};${color};${color}`}
          {...phase(tracks.approve.end, .42, 1, 1.65)} />
      </path>
      <g opacity="0">
        <animate attributeName="opacity" values="0;1;1;0;0" {...phase(start, .12, travelTime - .1, travelTime + .16)} />
        {[
          { length: 80, width: 8, opacity: .15, stroke: color },
          { length: 52, width: 4, opacity: .78, stroke: color },
          { length: 27, width: 2, opacity: 1, stroke: "white" },
        ].map(({ length, width, opacity, stroke }) => (
          <path key={length} d={d} pathLength="100" strokeDasharray={length + " 100"}
            strokeWidth={width} opacity={opacity} stroke={stroke}>
            <animate attributeName="stroke-dashoffset" values={`${length};${length - 100};${length - 100}`} {...travel} />
          </path>
        ))}
        <g stroke="none">
          <animateMotion path={d} keyPoints="0;1;1" {...travel} />
          <circle r={paper ? 41 : 31} fill={glow(id, color)} />
          {paper ? (
            <g>
              <animateTransform attributeName="transform" type="scale" values="0;.82;.82;0;0"
                {...phase(start, .32, travelTime - .32, travelTime)} />
              <g>
                <animateTransform attributeName="transform" type="rotate" values="-14;14;14" {...travel} />
                <Sheet id={id} proposal={step === "propose"} />
              </g>
            </g>
          ) : (
            <>
              <circle r="7" fill={color} />
              <circle r="4.3" fill="white" />
            </>
          )}
        </g>
      </g>
    </g>
  );
}

function Portrait({ id, glasses = false }: { id: string; glasses?: boolean }) {
  const hair = `url(#${id}${glasses ? "dark" : "hair"})`;
  return (
    <g clipPath={`url(#${id}portrait)`}>
      <circle r="39" fill={`url(#${id}${glasses ? "peach" : "purple"})`} />
      {glasses ? (
        <path d="M-25 16C-20 1 -29 -26 -4 -28C22 -32 21 -10 23 5L26 16Q6 28 -25 16" fill={hair} />
      ) : (
        <>
          <circle cx="-6" cy="-27" r="11" fill={hair} />
          <path d="M-12 -32Q-8 -36 -3 -34" stroke="#f4976d" strokeWidth="1.5" opacity=".65" fill="none" />
          <circle cy="-6" r="19.5" fill={hair} />
        </>
      )}
      <path d="M-31 41Q-30 20 -15 17L0 14L15 17Q30 20 31 41" fill={glasses ? `url(#${id}core)` : "#f7f5ff"} />
      <path d="M-6 7V15L-11 17Q0 31 11 17L6 15V7" fill="#ee9576" />
      {glasses ? (
        <path d="M-8 14L0 22L-7 27L-14 17ZM8 14L0 22L7 27L14 17Z" fill="#e9eaff" />
      ) : (
        <path d="M-11 19Q0 24 11 19L10 14Q0 18 -10 14Z" fill="#ebe6ff" />
      )}
      <g fill="#f3a185">
        <ellipse rx="3.5" ry="5" cx="-15" cy="0" />
        <ellipse rx="3.5" ry="5" cx="15" cy="0" />
      </g>
      <path
        d={glasses
          ? "M-16 -9Q-9 -9 -6 -20Q1 -10 16 -9V-3C16 9 6 14 0 14S-16 9 -16 -3Z"
          : "M-16 -8Q-4 -10 4 -19Q8 -11 16 -8V-3C16 8 6 14 0 14S-16 8 -16 -3Z"}
        fill={`url(#${id}skin)`}
      />
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M-10 -5Q-7 -7 -4 -5 M4 -5Q7 -7 10 -5" stroke="#593041" strokeWidth="1.4" />
        <path d="M0 -1L-1.2 3H1" stroke="#d87d64" strokeWidth="1.2" />
        <path d="M-3.5 6.5Q0 9.5 3.5 6.5" stroke="#9e4251" strokeWidth="1.7" />
        {glasses && (
          <g stroke="#2b2545" strokeWidth="1.9" fill="#eff3ff" fillOpacity=".15">
            <circle cx="-7.5" r="5.8" />
            <circle cx="7.5" r="5.8" />
            <path d="M-1.7 -1Q0 -2 1.7 -1 M-16 -3L-13 -2 M13 -2L16 -3" />
          </g>
        )}
      </g>
      <g fill="#322238">
        <ellipse cx="-7" rx="1.55" ry="2" />
        <ellipse cx="7" rx="1.55" ry="2" />
      </g>
      <circle cx="-16" cy="5" r="1.8" fill="#fff5c3" />
      <circle cx="16" cy="5" r="1.8" fill="#fff5c3" />
    </g>
  );
}

function Agent({ id }: { id: string }) {
  const { end } = tracks.process;
  return (
    <>
      <g fill={mint} opacity="0">
        <animate attributeName="opacity" values="0;1;1;0;0" {...phase(end - .2, .28, .64, 1.18)} />
        <path d={star} transform="translate(48 -40)" />
        <path d={star} transform="translate(32 -58) scale(.6)" />
        <path d={star} transform="translate(-51 -30) scale(.7)" />
      </g>
      <circle r="39" fill={`url(#${id}turquoise)`} />
      <g>
        <animateTransform attributeName="transform" type="translate" values="0 0;0 -3;0 0" dur="2.5s" repeatCount="indefinite" />
        <path d="M0 -11V-19" stroke="#262957" strokeWidth="3" />
        <circle cy="-20" r="4" fill="#262957" />
        <rect x="-28" y="-3" width="56" height="14" rx="6" fill="#227988" />
        <rect x="-24.5" y="-13" width="49" height="34" rx="15" fill={`url(#${id}glass)`} stroke="#bafff5" strokeWidth="1.6" />
        <g transform="translate(0 4)" fill="#9dffea">
          <g>
            <animateTransform attributeName="transform" type="scale" values="1 1;1 .1;1 1;1 1" {...phase(end, .08, .18)} />
            <rect x="-11" y="-6" width="6" height="12" rx="3" />
            <rect x="5" y="-6" width="6" height="12" rx="3" />
          </g>
        </g>
      </g>
    </>
  );
}

function Sheet({ id, proposal }: { id: string; proposal?: boolean }) {
  return (
    <g strokeLinejoin="round">
      <path d="M-17 -17Q-17 -22 -12 -22H6L17 -11V17Q17 22 12 22H-12Q-17 22 -17 17Z"
        stroke={proposal ? mint : "#83b5fa"} strokeWidth="1.4" fill={proposal ? "#e6fff7" : `url(#${id}paper)`} />
      <path d="M6 -22V-14Q6 -11 9 -11H17Z" fill={proposal ? "#35bba3" : "#8bbafc"} />
      <path d="M-9 -10H-3 M-9 -2H9 M-9 5H9 M-9 12H2" fill="none"
        stroke={proposal ? "#24938f" : "#537acf"} strokeWidth="2.6" strokeLinecap="round" />
      {proposal && (
        <g transform="translate(13 14)">
          <circle r="12" fill="#124b54" stroke={mint} strokeWidth="1.5" />
          <path d={star} fill={mint} />
        </g>
      )}
    </g>
  );
}

function Documents({ id }: { id: string }) {
  return (
    <>
      <circle r="39" fill={`url(#${id}glass)`} />
      {[-1, 1].map((side) => (
        <g key={side} transform={`translate(${side * 14} 3) rotate(${side * 21})`}>
          <g opacity=".85">
            <animateTransform attributeName="transform" type="translate"
              values={`0 0;${side * 5} -4;0 0;0 0`} {...phase(tracks.attach.start - .42, .38, 1)} />
            <Sheet id={id} />
          </g>
        </g>
      ))}
      <g transform="translate(0 -3)">
        <Sheet id={id} />
      </g>
    </>
  );
}

function Participant({ id, x, y, label, step, children }: {
  id: string; x: number; y: number; label: string; step: Track; children: ReactNode;
}) {
  const { color, start } = tracks[step];
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r="100" fill={glow(id, color)} opacity=".24">
        <animate attributeName="opacity" values=".24;1;.7;.24;.24" {...phase(start - .65, .48, .85, 1.5)} />
      </circle>
      <circle r="45" fill="none" stroke={color} opacity="0">
        <animate attributeName="r" values="45;66;66" {...phase(start - .36, 1.15)} />
        <animate attributeName="opacity" values="0;.85;0;0" {...phase(start - .36, .18, 1.15)} />
      </circle>
      <g>
        <animateTransform attributeName="transform" type="scale" values="1;1.075;1;1" {...phase(start - .46, .42, .95)} />
        <circle r="45" fill="#1d2143" stroke={color} strokeWidth="1.6" />
        {children}
        <circle r="39" stroke={`url(#${id}rim)`} fill="none" />
      </g>
      <text y="76">{label}</text>
    </g>
  );
}

function Confirmation({ start }: { start: number }) {
  return (
    <g fill={mint} opacity="0">
      <animate attributeName="opacity" values="0;1;0;0" {...phase(start, .24, 1.02)} />
      <circle r="65" fill="none" stroke={mint}>
        <animate attributeName="r" values="65;87;90;90" {...phase(start, .52, 1.02)} />
      </circle>
      <g>
        <animateTransform attributeName="transform" type="scale" values=".76;1;1.12;1.12" {...phase(start, .34, 1.02)} />
        <path d={star} transform="translate(-107 -10)" />
        <path d={star} transform="translate(-94 -33) scale(.54)" />
        <path d={star} transform="translate(101 5) scale(.85)" />
        <path d={star} transform="translate(112 -13) scale(.5)" />
        <path d={star} transform="translate(47 -89) scale(.7)" />
      </g>
    </g>
  );
}

function Task({ id }: { id: string }) {
  const finish = tracks.approve.end;
  const lines = [tracks.assign.end - .17, (tracks.assign.end + tracks.attach.end) / 2, tracks.attach.end];
  return (
    <g transform="translate(305 219)">
      <circle r="135" fill={glow(id, violet)} opacity=".5" />
      <circle r="128" fill={glow(id, mint)} opacity="0">
        <animate attributeName="opacity" values="0;.85;.45;0;0" {...phase(finish, .44, 1.15, 1.65)} />
      </circle>
      <circle r="77" fill="#9f88ff" fillOpacity=".08" stroke={violet} strokeOpacity=".35" />
      <circle r="77" transform="rotate(-90)" fill="none" pathLength="1" strokeDasharray="1" strokeWidth="2"
        strokeLinecap="round" stroke={mint} strokeDashoffset="1" opacity="0">
        <animate attributeName="stroke-dashoffset" values="1;0;0" {...phase(.15, finish - .15)} />
        <animate attributeName="opacity" values="0;.48;.62;1;1;0;0" {...phase(.15, 1, 7.9, finish, 9.1, 9.78)} />
      </circle>
      <Confirmation start={finish + .16} />
      <g fill="none" strokeLinecap="round">
        <animateTransform attributeName="transform" type="rotate" from="0" to="360" {...loop} />
        {[0, 180].map((angle) => (
          <g key={angle} transform={`rotate(${angle})`}>
            <path d="M45 -62A77 77 0 0 1 77 0" stroke={violet} strokeWidth="2" />
            <circle cx="77" r="13" fill={glow(id, violet)} />
            <circle cx="77" r="3.6" fill="white" />
          </g>
        ))}
      </g>
      <g>
        <animateTransform attributeName="transform" type="scale"
          values="1;.955;1.075;1;1" {...phase(finish - .1, .14, .37, .65)} />
        <circle r="66" fill="#282055" stroke={`url(#${id}rim)`} strokeWidth="1.5" />
        <circle r="59" fill={`url(#${id}core)`} />
        <circle r="59" fill={`url(#${id}turquoise)`} opacity="0">
          <animate attributeName="opacity" values="0;1;1;0;0" {...phase(finish, .34, 1.23, 1.65)} />
        </circle>
        <circle r="59" fill="none" stroke={`url(#${id}rim)`} strokeWidth="2" />
        <g stroke="white" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <animate attributeName="opacity" values="1;0;0;1;1" {...phase(finish, .18, 1.32, 1.64)} />
          <path d="M-10 -23H-15Q-22 -23 -22 -16V21Q-22 28 -15 28H15Q22 28 22 21V-16Q22 -23 15 -23H10" />
          <rect x="-10" y="-29" width="20" height="13" rx="4" />
          <path d="M-11 -5H11M-11 5H11M-11 15H3" strokeWidth="3.5" opacity=".32" />
          {lines.map((start, i) => (
            <path key={i} d={`M-11 ${10 * i - 5}H${i === 2 ? 3 : 11}`} pathLength="1" strokeDasharray="1" strokeWidth="3.5">
              <animate attributeName="stroke-dashoffset" values="1;0;0;1;1"
                {...phase(start, .34, finish + .3 - start, finish + .6 - start)} />
            </path>
          ))}
        </g>
        <path d="M-24 0L-7 17L26 -17" stroke="#154755" strokeWidth="8" fill="none"
          strokeLinecap="round" strokeLinejoin="round" pathLength="1" strokeDasharray="1" opacity="0">
          <animate attributeName="opacity" values="0;1;1;0;0" {...phase(finish + .18, .08, 1.1, 1.34)} />
          <animate attributeName="stroke-dashoffset" values="1;0;0" {...phase(finish + .18, .4)} />
        </path>
      </g>
      <text className="task-name" y="112">Spárovat doklady</text>
    </g>
  );
}

const Network = memo(function Network() {
  const id = useId();
  return (
    <>
      <Paints id={id} />
      <Orbits id={id} />
      {(Object.keys(tracks) as Track[]).map((step) => <Signal key={step} id={id} step={step} />)}
      <Participant id={id} x={112} y={111} label="Eva" step="assign"><Portrait id={id} /></Participant>
      <Participant id={id} x={112} y={362} label="Podklady" step="attach"><Documents id={id} /></Participant>
      <Participant id={id} x={498} y={111} label="AI agent" step="propose"><Agent id={id} /></Participant>
      <Participant id={id} x={498} y={362} label="Účetní" step="approve"><Portrait id={id} glasses /></Participant>
      <Task id={id} />
    </>
  );
});

export const CollaborationScene = memo(function CollaborationScene() {
  const svg = useRef<SVGSVGElement>(null);
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  useLayoutEffect(() => {
    const graph = svg.current!;
    graph.pauseAnimations();
    if (reduced) {
      graph.setCurrentTime(tracks.approve.end + 1.2);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) graph.unpauseAnimations();
      else graph.pauseAnimations();
    });
    observer.observe(graph);
    return () => observer.disconnect();
  }, [reduced]);
  return (
    <Stage>
      <svg
        viewBox="0 0 640 500"
        role="img"
        aria-label="Eva zadá úkol spárovat doklady a přiloží podklady. AI agent připraví návrh a účetní ho zkontroluje a potvrdí."
        ref={svg}
      >
        <Network />
      </svg>
    </Stage>
  );
});
