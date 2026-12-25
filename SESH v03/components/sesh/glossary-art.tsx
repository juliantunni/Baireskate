import type { ReactNode } from "react";

/** The part the word names, in the HUD's orange; the rest in greys. */
const HOT = "var(--primary)";
const CONCRETE = "#c9c6bd";
const SHADE = "#a5a299";

const Ground = ({ d }: { d: string }) => <path d={d} fill={CONCRETE} stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" />;
const Hot = ({ d, w = 5 }: { d: string; w?: number }) => (
  <>
    <path d={d} fill="none" stroke="var(--ink)" strokeWidth={w + 4} strokeLinecap="round" strokeLinejoin="round" />
    <path d={d} fill="none" stroke={HOT} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />
  </>
);
/** Which way it goes: a dashed path with its head. */
const Way = ({ d, head, turn }: { d: string; head: readonly [number, number]; turn: number }) => (
  <>
    <path d={d} fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeDasharray="5 4" strokeLinecap="round" />
    <path d="M-6 -4.5 L2 0 L-6 4.5 Z" fill="var(--ink)" transform={`translate(${head[0]} ${head[1]}) rotate(${turn})`} />
  </>
);
/** A board, side on, its middle at (x, y) between the wheels' feet; `hot`: the board itself is what counts. */
function Board({ x, y, turn = 0, hot = false, s = 1 }: { x: number; y: number; turn?: number; hot?: boolean; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${s})`}>
      <path d="M-21 -13 Q-17 -9 -13 -9 H13 Q17 -9 21 -13" fill="none" stroke="var(--ink)" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M-21 -13 Q-17 -9 -13 -9 H13 Q17 -9 21 -13" fill="none" stroke={hot ? HOT : "#f8f0d0"} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="-11" cy="-3.6" r="3.6" fill="#fff" stroke="var(--ink)" strokeWidth="2.2" />
      <circle cx="11" cy="-3.6" r="3.6" fill="#fff" stroke="var(--ink)" strokeWidth="2.2" />
    </g>
  );
}
/** Someone on a board (standing at x, y, leaning `turn`), arms out; `lead`: which leg is lit. */
function Rider({ x, y, turn = 0, s = 1, crouch = false, lead }: { x: number; y: number; turn?: number; s?: number; crouch?: boolean; lead?: "left" | "right" }) {
  const hip = crouch ? -25 : -31;
  const leg = (from: number, side: "left" | "right") => <path d={`M0 ${hip} L${from * 1.1} ${(hip - 13) / 2} L${from} -13`} fill="none" stroke={lead === side ? HOT : "var(--ink)"} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />;
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${s})`}>
      {leg(-9, "left")}
      {leg(9, "right")}
      <path d={`M0 ${hip} L1 ${hip - 15} M-14 ${hip - 9} L1 ${hip - 13} L15 ${hip - 10}`} fill="none" stroke="var(--ink)" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="1.5" cy={hip - 23} r="6" fill="#f8f0d0" stroke="var(--ink)" strokeWidth="2.5" />
      <Board x={0} y={0} />
    </g>
  );
}

const BOWL = "M2 24 H24 C24 56 36 66 56 66 H84 C104 66 116 56 116 24 H138 V84 H2 Z";
const QUARTER = "M2 74 H56 C82 74 96 58 98 28 H138 V84 H2 Z";
const FLOOR = "M2 70 H138 V84 H2 Z";

/** What each word looks like, by its id in lib/glossary/entries.ts. */
export const GLOSSARY_ART: Readonly<Record<string, ReactNode>> = {
  bowl: (
    <>
      <Ground d={BOWL} />
      <Hot d="M24 26 C24 56 36 66 56 66 H84 C104 66 116 56 116 26" />
      <Rider x={66} y={62} s={0.72} />
    </>
  ),
  coping: (
    <>
      <Ground d={BOWL} />
      <Hot d="M22 23 H25 M115 23 H118" w={9} />
      <Way d="M66 58 C46 58 36 50 33 36" head={[33, 34]} turn={-95} />
    </>
  ),
  hubba: (
    <>
      <Ground d="M2 26 H42 V36 H56 V46 H70 V56 H84 V66 H98 V74 H138 V84 H2 Z" />
      <path d="M34 14 H48 L108 58 V74 H98 L48 36 H34 Z" fill={HOT} stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" />
      <Rider x={74} y={33} turn={36} s={0.6} />
    </>
  ),
  barra: (
    <>
      <Ground d={FLOOR} />
      <path d="M34 48 V70 M106 48 V70" stroke="var(--ink)" strokeWidth="4" />
      <Hot d="M20 46 H120" w={6} />
      <Rider x={70} y={43} s={0.62} />
    </>
  ),
  cajon: (
    <>
      <Ground d={FLOOR} />
      <path d="M40 70 V58 H56 V46 H122 V70 Z" fill={HOT} stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" />
      <Way d="M12 62 C18 26 48 14 78 34" head={[80, 36]} turn={38} />
    </>
  ),
  pileton: (
    <>
      <Ground d="M2 26 H22 L42 66 H98 L118 26 H138 V84 H2 Z" />
      <path d="M58 66 L66 52 H80 L88 66 Z" fill={SHADE} stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" />
      <Hot d="M22 27 L42 66 H56 M90 66 H98 L118 27" />
    </>
  ),
  piramide: (
    <>
      <Ground d={FLOOR} />
      <path d="M22 70 L52 42 H88 L118 70 Z" fill={HOT} stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" />
      <Way d="M34 48 C48 14 92 14 104 46" head={[105, 49]} turn={70} />
    </>
  ),
  volcan: (
    <>
      <rect x="58" y="4" width="24" height="70" fill={SHADE} stroke="var(--ink)" strokeWidth="2.5" />
      <Ground d={FLOOR} />
      <path d="M20 70 C40 68 48 56 50 38 H90 C92 56 100 68 120 70 Z" fill={HOT} stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" />
    </>
  ),
  gradas: (
    <>
      <path d="M6 6 V40 M20 6 V40 M34 6 V40 M2 16 H36 M2 30 H36" stroke={SHADE} strokeWidth="2.5" />
      <Ground d="M2 36 H38 V53 H78 V70 H138 V84 H2 Z" />
      <Hot d="M28 36 H38 M68 53 H78" w={7} />
      <Rider x={112} y={70} s={0.6} />
    </>
  ),
  tubo: (
    <>
      <Ground d={FLOOR} />
      <circle cx="70" cy="42" r="36" fill={CONCRETE} stroke="var(--ink)" strokeWidth="2.5" />
      <circle cx="70" cy="42" r="29" fill="#f3efe4" stroke="var(--ink)" strokeWidth="9" />
      <circle cx="70" cy="42" r="29" fill="none" stroke={HOT} strokeWidth="5" />
      <Way d="M54 54 A20 20 0 1 1 84 56" head={[83, 58]} turn={125} />
    </>
  ),
  cradle: (
    <>
      <Ground d="M2 66 H60 C92 66 108 48 106 28 C105 14 92 6 74 8 L72 2 C100 -2 116 12 118 30 H138 V84 H2 Z" />
      <Hot d="M60 66 C92 66 107 48 106 28 C105 14 92 6 76 8" />
      <Rider x={103} y={36} turn={-100} s={0.55} crouch />
    </>
  ),
  flat: (
    <>
      <Ground d={FLOOR} />
      <Hot d="M6 70 H134" />
      <Rider x={70} y={66} s={0.72} />
    </>
  ),
  ollie: (
    <>
      <Ground d={FLOOR} />
      <Way d="M16 62 C36 16 104 16 122 58" head={[123, 61]} turn={68} />
      <Rider x={70} y={54} turn={-6} s={0.68} crouch />
    </>
  ),
  flip: (
    <>
      <Ground d={FLOOR} />
      <Board x={70} y={52} hot s={1.5} />
      <path d="M44 24 A30 11 0 0 1 98 24" fill="none" stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" />
      <path d="M-6 -4.5 L2 0 L-6 4.5 Z" fill="var(--ink)" transform="translate(99 26) rotate(55)" />
      <path d="M96 58 A30 9 0 0 1 44 58" fill="none" stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" />
      <path d="M-6 -4.5 L2 0 L-6 4.5 Z" fill="var(--ink)" transform="translate(43 56) rotate(-125)" />
    </>
  ),
  shove: (
    <>
      <Ground d="M2 78 H138 V84 H2 Z" />
      {/* (from above) */}
      <rect x="36" y="32" width="68" height="20" rx="10" fill={HOT} stroke="var(--ink)" strokeWidth="2.5" />
      <path d="M52 37 V47 M88 37 V47" stroke="var(--ink)" strokeWidth="2.5" />
      <Way d="M108 26 C94 4 46 4 32 24" head={[31, 26]} turn={122} />
      <Way d="M32 58 C46 76 94 76 108 60" head={[109, 58]} turn={-55} />
    </>
  ),
  manual: (
    <>
      <Ground d={FLOOR} />
      <Rider x={76} y={66} turn={-14} s={0.78} />
      <circle cx="68.5" cy="67" r="7.5" fill="none" stroke={HOT} strokeWidth="4" />
    </>
  ),
  grind: (
    <>
      <path d="M34 60 V84 M106 60 V84" stroke="var(--ink)" strokeWidth="4" />
      <path d="M8 58 H132" stroke="var(--ink)" strokeWidth="9" strokeLinecap="round" />
      <path d="M8 58 H132" stroke={SHADE} strokeWidth="5" strokeLinecap="round" />
      <Board x={70} y={56} s={1.6} />
      <Hot d="M52 53 V48 M88 53 V48" w={5} />
      <path d="M36 50 L26 44 M36 55 L22 53" stroke={HOT} strokeWidth="3" strokeLinecap="round" />
    </>
  ),
  slide: (
    <>
      <path d="M34 60 V84 M106 60 V84" stroke="var(--ink)" strokeWidth="4" />
      {/* (the board across the bar, from above and a little to the side) */}
      <path d="M8 56 H132" stroke="var(--ink)" strokeWidth="9" strokeLinecap="round" />
      <path d="M8 56 H132" stroke={SHADE} strokeWidth="5" strokeLinecap="round" />
      <rect x="35" y="33" width="66" height="18" rx="9" fill={HOT} stroke="var(--ink)" strokeWidth="2.5" transform="rotate(-62 68 42)" />
      <Way d="M96 34 H122" head={[126, 34]} turn={0} />
    </>
  ),
  stall: (
    <>
      <Ground d={QUARTER} />
      <Hot d="M97 27 H99" w={9} />
      <Rider x={96} y={25} s={0.44} crouch />
      <Way d="M40 66 C66 66 80 56 84 38" head={[85, 35]} turn={-75} />
    </>
  ),
  aire: (
    <>
      <Ground d={QUARTER} />
      <Way d="M90 40 C92 -2 72 -4 66 40" head={[66, 44]} turn={95} />
      <Rider x={98} y={24} turn={-55} s={0.5} crouch />
    </>
  ),
  grab: (
    <>
      <Ground d="M2 78 H138 V84 H2 Z" />
      <Rider x={70} y={62} turn={-8} s={0.95} crouch />
      <Hot d="M72 24 L94 34 L90 45" w={4} />
    </>
  ),
  combo: (
    <>
      <Ground d={FLOOR} />
      {([["1", 28], ["2", 70], ["3", 112]] as const).map(([n, x]) => (
        <g key={n}>
          <circle cx={x} cy="38" r="15" fill={HOT} stroke="var(--ink)" strokeWidth="2.5" />
          <text x={x} y="45" textAnchor="middle" className="font-display" fontSize="19" fontWeight="900" fill="var(--ink)">
            {n}
          </text>
        </g>
      ))}
      <path d="M46 38 H52 M88 38 H94" stroke="var(--ink)" strokeWidth="4" strokeLinecap="round" />
    </>
  ),
  goofy: (
    <>
      <Ground d={FLOOR} />
      {/* (both heading right: the lit leg is the left one, and then the right one) */}
      <Rider x={38} y={66} s={0.66} lead="right" />
      <Rider x={102} y={66} s={0.66} lead="right" />
      <text x="38" y="82" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--ink)">izquierdo</text>
      <text x="102" y="82" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--ink)">derecho</text>
    </>
  ),
  fsbs: (
    <>
      {/* (from above: the bar, and someone facing it or with their back to it) */}
      <Ground d="M2 2 H138 V82 H2 Z" />
      <Hot d="M70 10 V74" w={6} />
      {([["FS", 34, 1], ["BS", 106, 1]] as const).map(([n, x]) => (
        <g key={n}>
          <rect x={x - 7} y="22" width="14" height="36" rx="7" fill="#f8f0d0" stroke="var(--ink)" strokeWidth="2.5" />
          <circle cx={x} cy="40" r="7" fill="var(--ink)" />
          <path d={`M${x + 10} 36 L${x + 17} 40 L${x + 10} 44 Z`} fill="var(--ink)" />
          <text x={x} y="75" textAnchor="middle" className="font-display" fontSize="12" fontWeight="900" fill="var(--ink)">
            {n}
          </text>
        </g>
      ))}
    </>
  ),
  fakie: (
    <>
      <Ground d={FLOOR} />
      <Rider x={78} y={66} s={0.78} />
      <Hot d="M46 44 H18 M26 36 L18 44 L26 52" w={5} />
    </>
  ),
  sesh: (
    <>
      <Ground d={FLOOR} />
      <Rider x={30} y={66} s={0.62} />
      <Rider x={70} y={66} s={0.72} />
      <Rider x={110} y={66} s={0.62} />
    </>
  ),
};

/** The drawing of a word (decorative: its meaning is in the text next to it). */
export function GlossaryArt({ id, className }: { id: string; className?: string }) {
  return (
    <svg viewBox="0 0 140 84" className={className} aria-hidden="true">
      <rect width="140" height="84" fill="#eaf3f5" />
      {GLOSSARY_ART[id]}
    </svg>
  );
}
