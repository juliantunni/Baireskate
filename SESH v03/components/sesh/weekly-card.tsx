"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import useSWR from "swr";
import { ChevronDown, Trophy } from "lucide-react";
import type { WeeklyTop } from "@/lib/legacy/types";
import { legacy } from "@/lib/legacy/client";
import { news } from "@/lib/news";
import { learned } from "@/lib/progress/learned";
import { cn } from "@/lib/utils";
import { WEEKLY } from "@/lib/weekly";
import { fetchTop, resetsIn } from "./weekly-top";
import { useCompeting } from "./quest-ui";
import { CloseButton } from "./ui/close-button";
import { formatPoints, useHud } from "./use-hud";

/** Swiped this far to the right, it goes (px); a quick flick needs less. */
const SWIPE_PX = 90;
const FLICK_PX = 30;
const FLICK_SPEED = 0.5;

/**
 * The week's news as you get into the park (once you've landed a trick, ever), until you close it: the pink button, or on a phone a swipe
 * to the right. Each one comes up until it's been opened or closed once, on any device with your account;
 * afterwards it's in the pause.
 */
export function WeeklyNotice() {
  const { phase } = useHud();
  const competing = useCompeting();
  // Someone new has enough on the screen (where to go, how to push off): after their first trick.
  const tricks = useSyncExternalStore(learned.subscribe, learned.get, learned.get);
  const { bestCombo } = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const started = tricks.length > 0 || bestCombo > 0;
  return phase === "playing" && !competing && started ? <Notice /> : null;
}
function Notice() {
  useSyncExternalStore(news.subscribe, news.get, () => 0);
  const drag = useRef<{ x: number; y: number; at: number; sideways: boolean } | null>(null);
  const [dx, setDx] = useState(0);
  const [held, setHeld] = useState(false);
  const [gone, setGone] = useState(false);
  // (opened or closed it's read, for good; it stays while it's open, and slides out)
  const [staying, setStaying] = useState(false);
  // (a swipe that ends on the card's own button isn't a tap on it)
  const swiped = useRef(false);
  useEffect(() => {
    if (!gone) return;
    const timer = setTimeout(() => setStaying(false), 200);
    return () => clearTimeout(timer);
  }, [gone]);
  if (news.isRead(WEEKLY.id) && !staying) return null;
  const read = () => {
    setStaying(true);
    news.readUpdate(WEEKLY.id);
  };
  const close = () => {
    read();
    setGone(true);
  };
  const end = (e: React.PointerEvent, cancelled = false) => {
    const from = drag.current;
    drag.current = null;
    setHeld(false);
    if (!from?.sideways) return;
    const moved = e.clientX - from.x;
    const fast = moved > FLICK_PX && moved / Math.max(1, e.timeStamp - from.at) > FLICK_SPEED;
    if (!cancelled && (moved > SWIPE_PX || fast)) close();
    else setDx(0);
  };
  return (
    <div
      className="pointer-events-auto relative z-20 w-[min(18rem,calc(100vw-5.5rem))] touch-pan-y"
      style={{ transform: gone ? "translateX(110vw)" : `translateX(${dx}px)`, opacity: gone ? 0 : 1, transition: held ? "none" : "transform 200ms ease-in, opacity 200ms ease-in" }}
      onPointerDown={(e) => {
        swiped.current = false;
        if (e.pointerType !== "touch" || !e.isPrimary) return;
        drag.current = { x: e.clientX, y: e.clientY, at: e.timeStamp, sideways: false };
      }}
      onPointerMove={(e) => {
        const from = drag.current;
        if (!from) return;
        const x = e.clientX - from.x;
        if (!from.sideways) {
          if (x < 8 || x < Math.abs(e.clientY - from.y)) return;
          from.sideways = true;
          swiped.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          setHeld(true);
        }
        setDx(Math.max(0, x));
      }}
      onPointerUp={(e) => end(e)}
      onPointerCancel={(e) => end(e, true)}
      onClickCapture={(e) => {
        if (!swiped.current) return;
        swiped.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <WeeklyCard onOpen={read} onClose={close} />
    </div>
  );
}

/**
 * The week's news (lib/weekly.ts): one line until it's tapped, then what's new, who won last week (or
 * who's ahead in this one) and when it closes. In the pause, `NUEVO` until it's been opened; with
 * `onClose` (in the park), a close button, and folding it closes it.
 */
export function WeeklyCard({ className, onOpen, onClose }: { className?: string; onOpen?: () => void; onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  useSyncExternalStore(news.subscribe, news.get, () => 0);
  const fresh = !onClose && !news.isRead(WEEKLY.id);
  const { data } = useSWR<WeeklyTop>("/api/park?top=1", fetchTop, { refreshInterval: 120_000 });
  const won = data?.last ?? null;
  const ahead = data?.top[0] ?? null;
  const toggle = () => {
    if (open && onClose) return onClose();
    if (!open) (onOpen ?? (() => news.readUpdate(WEEKLY.id)))();
    setOpen(!open);
  };
  return (
    <section className={cn("rounded-lg border-[3px] border-ink bg-[#fff3b0] text-ink shadow-[3px_3px_0_0_var(--ink)]", className)} aria-label="Novedad de la semana">
      <div className="flex items-center">
        <button
          type="button"
          onClick={(e) => {
            toggle();
            // (in the park the space bar is the ollie, not this button again)
            if (onClose) e.currentTarget.blur();
          }}
          aria-expanded={open}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-2.5 py-1.5 text-left focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim"
        >
          {fresh ? <span className="shrink-0 rounded-md border-2 border-ink bg-primary px-1 py-0.5 font-display text-[11px] uppercase leading-none">Nuevo</span> : null}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="font-display text-[13px] uppercase leading-none">{WEEKLY.title}</span>
            <span className="text-xs leading-tight">
              {won ? `Ganó la semana: ${won.name}` : ahead ? `Va ganando: ${ahead.name}` : "Semana nueva"}
              {data ? ` · cierra en ${resetsIn(data.endsAt, Date.now())}` : ""}
            </span>
          </span>
          <ChevronDown className={cn("size-5 shrink-0 transition-transform", open && "rotate-180")} aria-hidden="true" />
        </button>
        {onClose ? <CloseButton onClick={onClose} label="Cerrar la novedad" className="mr-1.5 size-8" /> : null}
      </div>
      {open ? (
        <div className="flex flex-col gap-2 border-t-2 border-ink px-2.5 py-2 text-[13px] leading-snug">
          <ul className="flex list-disc flex-col gap-1 pl-4">
            {WEEKLY.text.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          {won ? (
            <p className="flex items-center gap-1.5 font-semibold">
              <Trophy className="size-4 shrink-0 fill-accent" aria-hidden="true" />
              Ganó la semana pasada: {won.name}, {formatPoints(won.best)}
            </p>
          ) : null}
          {ahead ? (
            <p>
              Esta semana va ganando <strong>{ahead.name}</strong> con {formatPoints(ahead.best)}.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
