import { memo, useId, useLayoutEffect, useRef } from "react";
import { useMediaQuery } from "@mui/material";
import { styled } from "@mui/material/styles";

const lavender = "#b2a1ff";
const mint = "#65ebd0";
const ice = "#9bcfff";

const Stage = styled("div")({
  width: "100%",
  minWidth: 0,
  "& > svg": { width: "100%", height: "auto", display: "block", overflow: "visible" },
  "& text": {
    fontSize: 20,
    fontWeight: 600,
    fill: "#f6f5ff",
    stroke: "#27234c",
    strokeWidth: 3,
    strokeLinejoin: "round",
    paintOrder: "stroke",
    textAnchor: "middle",
  },
  "& .task-name": { fontSize: 24, fontWeight: 670, letterSpacing: "-.025em" },
  "@media(max-width: 1000px)": {
    "& text": { fontSize: 24 },
    "& .task-name": { fontSize: 27 },
  },
});

// Each hand-off takes two seconds of the same ten-second SVG timeline.
const paths = [
  ["M123 130 C193 123 223 149 305 221", lavender],
  ["M143 356 C223 342 199 241 305 221", ice],
  ["M305 221 C370 144 397 103 486 120", mint],
  ["M486 120 C613 124 586 363 461 383", mint],
  ["M461 383 C414 355 441 255 305 221", lavender],
] as const;

function Signal({ step }: { step: number }) {
  const [d, color] = paths[step];
  return (
    <g fill="none" stroke={color} strokeLinecap="round">
      <path d={d} strokeWidth="2" opacity=".54" />
      <path d={d} strokeWidth="10" opacity=".055" />
      <g>
        <animate
          attributeName="opacity"
          values="0;1;1;0;0"
          keyTimes="0;.025;.175;.2;1"
          dur="10s"
          begin={2 * step - 10 + "s"}
          repeatCount="indefinite"
        />
        <path d={d} strokeWidth="3" />
        <g>
          <animateMotion
            path={d}
            keyPoints="0;1;1"
            keyTimes="0;.2;1"
            calcMode="linear"
            dur="10s"
            begin={2 * step - 10 + "s"}
            repeatCount="indefinite"
          />
          <circle r="16" stroke="none" fill={color} opacity=".14" />
          <circle r="9" stroke="none" fill={color} opacity=".45" />
          <circle r="4" fill="white" />
        </g>
      </g>
    </g>
  );
}

// Small branches around the participants echo the document links in the main graph.
function Branch({ x, y, angle, color }: { x: number; y: number; angle: number; color: string }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle})`} fill={color}>
      <path
        fill="none"
        stroke={color}
        opacity=".35"
        d="M0 0 Q33 -10 69 0 Q96 10 126 -8 M50 -4 Q75 0 94 -31 M81 3 Q106 7 110 28 M67 -6 L77 -28"
      />
      <circle cx="69" r="4">
        <animate attributeName="opacity" values=".4;1;.4" dur="4s" begin={-x / 100 + "s"} repeatCount="indefinite" />
      </circle>
      <circle cx="94" cy="-31" r="5" opacity=".85" />
      <circle cx="77" cy="-28" r="2" />
      <circle cx="126" cy="-8" r="3" />
      <circle cx="110" cy="28" r="4" opacity=".7" />
      <circle cx="125" cy="20" r="2" />
    </g>
  );
}

function Document({ x, y, angle, done }: { x: number; y: number; angle: number; done?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle})`}>
      <path
        d="M-17 -17 Q-17 -22 -12 -22 H6 L17 -11 V17 Q17 22 12 22 H-12 Q-17 22 -17 17Z"
        stroke={done ? mint : ice}
        strokeWidth="1.7"
        fill={done ? "#194348" : "#26365e"}
      />
      <path d="M6 -22V-11H17Z" fill={done ? mint : ice} />
      {done ? (
        <path d="M-9 2L-3 8L10 -5" fill="none" stroke={mint} strokeWidth="4" strokeLinecap="round" />
      ) : (
        <path d="M-9 -9H-3 M-9 -1H9 M-9 6H5 M-9 13H1" stroke={ice} strokeWidth="2" strokeLinecap="round" />
      )}
    </g>
  );
}

function Portrait({ glasses = false }: { glasses?: boolean }) {
  const hair = glasses ? "#352b48" : "#772f37";
  return (
    <>
      <circle r="37" fill={glasses ? "#ffccad" : "#c2b5ff"} />
      {glasses ? (
        <path d="M-24 13 C-27 -12 -14 -27 1 -27 C19 -28 22 -9 24 13 Q0 25 -24 13" fill={hair} />
      ) : (
        <circle cx="7" cy="-22" r="11" fill={hair} />
      )}
      <path d="M-24 28 Q-22 14 0 14 Q22 14 24 28 A37 37 0 0 1 -24 28" fill={glasses ? "#7661dc" : "#fcfaff"} />
      <path d="M-6 7V16Q0 24 6 16V7" fill="#ed936e" />
      <circle cy="-7" r="19" fill={hair} />
      <path d="M-15 -8Q-4 -9 2 -19 Q8 -10 15 -9 V-3C15 9 8 14 0 14C-8 14 -15 9 -15 -3Z" fill="#ffb28e" />
      <g fill="#352438">
        <circle cx="-6" cy="-2" r="1.65" />
        <circle cx="6" cy="-2" r="1.65" />
      </g>
      <g fill="none" stroke={hair} strokeLinecap="round" strokeWidth="1.7">
        <path d="M-3.5 6 Q0 9 3.5 6" />
        {glasses && (
          <>
            <circle cx="-7" cy="-2" r="5.7" />
            <circle cx="7" cy="-2" r="5.7" />
            <path d="M-1 -3H1" />
          </>
        )}
      </g>
    </>
  );
}

const Network = memo(function Network() {
  const id = useId();
  return (
    <>
      <defs>
        <radialGradient id={id + "halo"}>
          <stop stopColor="#8469ff" stopOpacity=".5" />
          <stop offset="1" stopColor="#6740ff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id + "task"} x2="1" y2="1">
          <stop stopColor="#a697ff" />
          <stop offset="1" stopColor="#5337d2" />
        </linearGradient>
      </defs>
      <circle cx="305" cy="221" r="206" fill={`url(#${id}halo)`} />
      <g fill="none" stroke="#cec6ff" strokeOpacity=".17">
        <circle cx="305" cy="221" r="158" strokeDasharray="2 8" />
        <circle cx="305" cy="221" r="217" strokeDasharray="2 10" />
      </g>
      <Branch x={123} y={130} angle={-36} color={lavender} />
      <Branch x={123} y={130} angle={131} color={lavender} />
      <Branch x={486} y={120} angle={-141} color={mint} />
      <Branch x={486} y={120} angle={-20} color={mint} />
      <Branch x={461} y={383} angle={-15} color={lavender} />
      <Branch x={461} y={383} angle={148} color={lavender} />
      <Branch x={143} y={356} angle={25} color={ice} />
      <path d="M72 305Q128 304 143 356T82 396 M143 356Q143 318 155 284" stroke={ice} strokeOpacity=".5" fill="none" />
      {paths.map((_, step) => (
        <Signal key={step} step={step} />
      ))}
      <Document x={72} y={305} angle={-19} />
      <Document x={82} y={396} angle={-9} />
      <Document x={155} y={284} angle={12} />
      <Document x={143} y={356} angle={6} />
      <Document x={556} y={243} angle={8} done />
      <text x="146" y="426">
        Podklady
      </text>
      <g transform="translate(123 130)">
        <circle r="44" stroke={lavender} fill="#27244d" strokeWidth="1.5" />
        <Portrait />
        <text y="74">Eva</text>
      </g>
      <g transform="translate(461 383)">
        <circle r="44" stroke={lavender} fill="#27244d" strokeWidth="1.5" />
        <Portrait glasses />
        <text y="74">Účetní</text>
      </g>
      <g transform="translate(486 120)">
        <circle r="56" fill={mint} opacity=".09" />
        <circle r="44" fill="#154047" stroke={mint} strokeWidth="1.5" />
        <circle r="37" fill={mint} />
        <g fill="#153043">
          <path stroke="#153043" strokeWidth="3" d="M0 -21V-10" />
          <circle cy="-22" r="4" />
          <rect x="-24" y="-13" width="48" height="32" rx="13" />
        </g>
        <g fill="#93ffe2">
          <rect x="-11" y="-3" width="6" height="11" rx="3" />
          <rect x="5" y="-3" width="6" height="11" rx="3" />
        </g>
        <text y="74">AI agent</text>
      </g>
      <g transform="translate(305 221)">
        <circle r="76" fill="#8478ff" fillOpacity=".14" stroke={lavender} strokeOpacity=".3" />
        <g>
          <animateTransform
            attributeName="transform"
            type="rotate"
            from="0"
            to="360"
            dur="16s"
            repeatCount="indefinite"
          />
          <circle r="76" stroke={lavender} fill="none" strokeWidth="2" strokeDasharray="36 203" strokeLinecap="round" />
          <circle r="5" cx="-76" fill="#edeaff" />
          <circle r="5" cx="76" fill="#edeaff" />
        </g>
        <circle r="65" fill="#28234e" stroke={lavender} strokeWidth="2" />
        <circle r="57" fill={`url(#${id}task)`} />
        <g stroke="white" fill="none" strokeWidth="4.3" strokeLinecap="round" strokeLinejoin="round">
          <rect x="-22" y="-23" width="44" height="51" rx="7" />
          <rect x="-10" y="-30" width="20" height="13" rx="4" fill="#9785fa" />
          <path d="M-11 5L-4 12L12 -4" />
        </g>
        <text className="task-name" y="109">
          Spárovat doklady
        </text>
      </g>
    </>
  );
});

export const CollaborationScene = memo(function CollaborationScene() {
  const svg = useRef<SVGSVGElement>(null);
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  useLayoutEffect(() => {
    const graph = svg.current!;
    graph.pauseAnimations();
    if (reduced) return;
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
        aria-label="Eva zadá úkol spárovat doklady. AI agent připraví návrh a účetní ho zkontroluje."
        ref={svg}
      >
        <Network />
      </svg>
    </Stage>
  );
});
