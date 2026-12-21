"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { TRICK_CATALOG, TRICK_TABS, type TrickTab } from "@/lib/progress/catalog";
import { learned } from "@/lib/progress/learned";
import { cn } from "@/lib/utils";
import { StickTip } from "./stick-tip";
import { news } from "@/lib/news";
import { RedDot } from "./news-dot";

const EMPTY: readonly string[] = [];
/** The notebook's colours (Julián's drawing): purple ink, green ticks, a light-blue margin line. */
const INK = "#4e3e9b";
const TICK = "#8cc63f";
const LINE = "#90c9e0";
const PAPER = "#f8f8f0";
const POSTIT_ON = "#efedb4";
const POSTIT_OFF = "#a6a58a";

// Julián's drawings (Desktop/Sesh/assets: hoja, postit, checkbox, checkmark), cleaned of the stray artboard shape.
/** One hole punched in the top of the page (hoja.svg's edge, a period of it): repeated along the top. */
const HOLE_W = 79.44;
const HOLE_H = 74.58;
const HOLE_EDGE = "M0,74.58 C17.56,74.58 31.77,60.35 31.77,42.79 C31.77,31.11 25.47,20.91 16.09,15.39 L19.12,0 H60.32 L63.35,15.39 C53.97,20.9 47.67,31.11 47.67,42.79 C47.67,60.35 61.9,74.58 79.44,74.58";
const holeTile = (paper: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${HOLE_W} ${HOLE_H}'><path d='${HOLE_EDGE} Z' fill='${paper}'/><path d='${HOLE_EDGE}' fill='none' stroke='#181820' stroke-width='7'/></svg>`,
  )}")`;

/** The punched top of the page: holes the background shows through. */
function Holes() {
  return <div aria-hidden="true" className="h-7 w-full shrink-0" style={{ backgroundImage: holeTile(PAPER), backgroundSize: "auto 100%", backgroundRepeat: "repeat-x", backgroundPosition: "center top" }} />;
}

/** A tab: a post-it stuck above the notebook (postit.svg; the one you're on, bright). */
function PostIt({ label, on, tilt, onClick, dot }: { label: string; on: boolean; tilt: number; onClick: () => void; dot?: boolean }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={on}
      onClick={onClick}
      className="relative flex h-14 min-w-0 flex-1 items-center justify-center px-2 text-center leading-[0.95] transition-transform focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim sm:h-16"
      style={{ color: INK, transform: `rotate(${tilt}deg) translateY(${on ? -2 : 4}px)`, fontFamily: "var(--font-marker)", filter: "drop-shadow(4px 4px 0 var(--ink))" }}
    >
      <svg aria-hidden="true" viewBox="0 0 380.07 241.67" preserveAspectRatio="none" className="absolute inset-0 size-full">
        <polygon points="372.25 0 0 22.82 13.28 241.67 380.07 214.18 372.25 0" fill={on ? POSTIT_ON : POSTIT_OFF} stroke="#181820" strokeWidth={3} vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="relative text-[clamp(13px,4vw,19px)]">{label}</span>
      {dot ? <RedDot className="right-0 top-0" /> : null}
    </button>
  );
}

/** A box (checkbox.svg), ticked (checkmark.svg) once you've learned it. */
function Check({ done }: { done: boolean }) {
  return (
    <span role="img" aria-label={done ? "Aprendido" : "Todavía no"} className="relative block h-6 w-7 shrink-0">
      <svg aria-hidden="true" viewBox="0 0 99.48 83" className="absolute inset-0 size-full overflow-visible" fill={INK}>
        <path d="M17.25,82.67c20.91-.17,41.82-.35,62.73-.52,9.65-.08,9.67-15.08,0-15-20.91.17-41.82.35-62.73.52-9.65.08-9.67,15.08,0,15h0Z" />
        <path d="M6.84,18.41c2.15,17.99,3.14,36.06,2.96,54.17-.09,9.65,14.91,9.66,15,0,.17-18.11-.82-36.19-2.96-54.17-.48-4.02-3.1-7.5-7.5-7.5-3.68,0-7.98,3.45-7.5,7.5h0Z" />
        <path d="M9.35,21.73c22.74-5.3,45.91-7.44,69.24-6.53,9.65.38,9.64-14.62,0-15C53.98-.76,29.35,1.67,5.37,7.27-4.03,9.46-.05,23.93,9.35,21.73h0Z" />
        <path d="M99.32,64.74c-2.59-13.42-4.04-26.95-4.45-40.61-.29-9.63-15.29-9.67-15,0,.45,14.98,2.15,29.88,4.99,44.6,1.83,9.47,16.29,5.46,14.46-3.99h0Z" />
      </svg>
      {done ? (
        <svg aria-hidden="true" viewBox="0 0 65.7 73.59" className="absolute -top-2 left-2 h-7 w-6" fill={TICK}>
          <path d="M2.14,44.52c6.05,7.47,12.1,14.93,18.16,22.4,2.82,3.48,5.53,6.85,10.47,6.66s7.31-4.08,9.15-8.08c8.3-18.09,16.61-36.18,24.91-54.26,1.7-3.71,1.02-8.04-2.69-10.26-3.21-1.92-8.58-.98-10.26,2.69-4.49,9.79-8.98,19.57-13.47,29.36-2.18,4.74-4.36,9.49-6.53,14.23-1.09,2.37-2.18,4.74-3.27,7.12-.54,1.19-1.09,2.37-1.63,3.56s-2.56,3.67.02,1.68l3.79-1.02-1.03-.04,3.79,1.02c-1.72-1.1-3.13-3.87-4.44-5.49l-5.45-6.72c-3.63-4.48-7.26-8.96-10.89-13.44-2.57-3.17-7.93-2.62-10.61,0-3.14,3.08-2.54,7.48,0,10.61h0Z" />
        </svg>
      ) : null}
    </span>
  );
}

/**
 * "Trucos" (pause menu, and from "Progreso"): a spiral notebook with every trick, a tick for the ones you've learned and, for
 * those only, a "?" with how it's done (the others are yours to discover). Post-its on top for the three lists; the list scrolls between the blue line and
 * the bottom of the page.
 */
export function TricksPanel({ onClose }: { onClose: () => void }) {
  const done = useSyncExternalStore(learned.subscribe, learned.get, () => EMPTY);
  const [tab, setTab] = useState<TrickTab>("trucos");
  const [open, setOpen] = useState<string | null>(null);
  // Tricks just learned glow (and their post-it has a dot) while the notebook is open; closing it, they're seen.
  const [fresh] = useState(() => new Set(TRICK_CATALOG.filter((t) => news.isNew("truco", t.id)).map((t) => t.id)));
  useEffect(() => () => news.seen("truco", [...fresh]), [fresh]);
  useEffect(() => {
    learned.start();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  const have = new Set(done);
  const list = TRICK_CATALOG.filter((t) => t.tab === tab);
  const got = list.filter((t) => have.has(t.id)).length;

  return (
    <div
      data-pad-menu
      className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-ink/80 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Tus trucos" className="relative flex h-[min(42rem,calc(100dvh-2rem))] w-full max-w-md flex-col">
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar"
          autoFocus
          className="absolute -right-1 -top-1 z-10 flex size-9 items-center justify-center rounded-lg border-[3px] border-ink bg-card text-ink shadow-[3px_3px_0_0_var(--ink)] focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
        <div role="tablist" aria-label="Listas" className="flex shrink-0 gap-3 pl-1 pr-11">
          {TRICK_TABS.map((t, i) => (
            <PostIt
              key={t.id}
              label={t.label}
              on={tab === t.id}
              tilt={[-2, 1.5, -1][i] ?? 0}
              dot={TRICK_CATALOG.some((x) => x.tab === t.id && fresh.has(x.id))}
              onClick={() => {
                setTab(t.id);
                setOpen(null);
              }}
            />
          ))}
        </div>
        <div className="relative mt-4 flex min-h-0 flex-1 flex-col" style={{ filter: "drop-shadow(5px 5px 0 var(--ink))" }}>
          <Holes />
          <div className="flex min-h-0 flex-1 flex-col rounded-b-2xl border-[3px] border-t-0 border-ink" style={{ background: PAPER }}>
          <p className="shrink-0 px-4 pb-3 pt-3 text-center text-[15px] lowercase text-[#5d5d5d]" style={{ fontFamily: "var(--font-marker)" }}>
            aprendiste {got} de {list.length}
          </p>
          <div className="h-1 shrink-0" style={{ background: LINE }} />
          {/* Only this scrolls: from the blue line to the bottom of the page. */}
          <ul role="tabpanel" className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_bottom,black_88%,transparent)]">
            {list.map((t) => {
              const known = have.has(t.id);
              const isOpen = known && open === t.id;
              return (
                <li key={t.id} className="border-b-[3px] border-[#e2e2dc]">
                  <div className="flex items-center gap-2 px-4 py-2.5" style={{ color: INK, fontFamily: "var(--font-marker)" }}>
                    <span className={cn("min-w-0 flex-1 truncate text-[clamp(17px,5vw,22px)] leading-tight", fresh.has(t.id) && "rounded-md bg-[#fff3b0] px-1 news-glow")}>• {t.name}</span>
                    <Check done={known} />
{/* How it's done: only for the ones you've found (the rest you discover riding). */}
                    {known ? (
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-label={`Cómo se hace: ${t.name}`}
                      onClick={() => setOpen(isOpen ? null : t.id)}
                      className={cn("flex size-8 shrink-0 items-center justify-center rounded-md text-[22px] leading-none focus-visible:outline-4 focus-visible:outline-trim", isOpen && "bg-[#efebb4]")}
                    >
                      ?
                    </button>
                    ) : (
                      <span aria-hidden="true" className="size-8 shrink-0" />
                    )}
                  </div>
                  {isOpen ? (
                    <div className="px-4 pb-3 text-sm leading-snug text-ink">
                      <StickTip tip={t.tip} text />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
