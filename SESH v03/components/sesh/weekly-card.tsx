"use client";

import { L } from "@/lib/i18n";
import { useState, useSyncExternalStore } from "react";
import useSWR from "swr";
import { ChevronDown, Trophy } from "lucide-react";
import type { WeeklyTop } from "@/lib/legacy/types";
import { legacy } from "@/lib/legacy/client";
import { news } from "@/lib/news";
import { npc } from "@/lib/quests/npc";
import { learned } from "@/lib/progress/learned";
import { cn } from "@/lib/utils";
import { weeklyNews } from "@/lib/weekly";
import { fetchTop, resetsIn } from "./weekly-top";
import { AgendaButton } from "./agenda-button";
import { usePresent } from "./gift-notice";
import { useNoticeTurn } from "./goals-ui";
import { useCompeting } from "./quest-ui";
import { CloseButton } from "./ui/close-button";
import { SwipeAway } from "./ui/swipe-away";
import { formatPoints, useHud } from "./use-hud";

/**
 * The week's news as you get into the park (once you've landed a trick, ever), until you close it: the pink button, or on a phone a swipe
 * to the right. Each one comes up until it's been opened or closed once, on any device with your account;
 * afterwards it's in the pause.
 */
export function WeeklyNotice() {
  const { phase } = useHud();
  const competing = useCompeting();
  const talking = useSyncExternalStore(npc.subscribe, () => npc.talking, () => false);
  // Someone new has enough on the screen (where to go, how to push off): after their first trick.
  const tricks = useSyncExternalStore(learned.subscribe, learned.get, learned.get);
  const { bestCombo } = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const started = tricks.length > 0 || bestCombo > 0;
  const turn = useNoticeTurn();
  return phase === "playing" && turn && !competing && !talking && started ? <Notice /> : null;
}
function Notice() {
  useSyncExternalStore(news.subscribe, news.get, () => 0);
  const present = usePresent();
  const { id } = weeklyNews();
  // (opened or closed it's read, for good; it stays while it's open, and slides out)
  const [staying, setStaying] = useState(false);
  // One at a time: the holidays' present first.
  if (present || (news.isRead(id) && !staying)) return null;
  const read = () => {
    setStaying(true);
    news.readUpdate(id);
  };
  return (
    <SwipeAway onClose={read} onGone={() => setStaying(false)}>
      {(close) => <WeeklyCard onOpen={read} onClose={close} />}
    </SwipeAway>
  );
}

/**
 * The week's news (lib/weekly.ts): one line until it's tapped, then what's new, who won last week (or
 * who's ahead in this one) and when it closes. In the pause, `NUEVO` until it's been opened; with
 * `onClose` (in the park), a close button, and folding it closes it.
 */
export function WeeklyCard({ className, onOpen, onClose }: { className?: string; onOpen?: () => void; onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  const weekly = weeklyNews();
  useSyncExternalStore(news.subscribe, news.get, () => 0);
  const fresh = !onClose && !news.isRead(weekly.id);
  const { data } = useSWR<WeeklyTop>("/api/park?top=1", fetchTop, { refreshInterval: 120_000 });
  const won = data?.last ?? null;
  const ahead = data?.top[0] ?? null;
  const toggle = () => {
    if (open && onClose) return onClose();
    if (!open) (onOpen ?? (() => news.readUpdate(weekly.id)))();
    setOpen(!open);
  };
  return (
    <section className={cn("rounded-lg border-[3px] border-ink bg-[#fff3b0] text-ink shadow-[3px_3px_0_0_var(--ink)]", className)} aria-label={L("Novedad de la semana", "This week's news")}>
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
          {fresh ? <span className="shrink-0 rounded-md border-2 border-ink bg-primary px-1 py-0.5 font-display text-[11px] uppercase leading-none">{L("Nuevo", "New")}</span> : null}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="font-display text-[13px] uppercase leading-none">{weekly.title}</span>
            <span className="text-xs leading-tight">
              {won ? L(`Ganó la semana: ${won.name}`, `Week winner: ${won.name}`) : ahead ? L(`Va ganando: ${ahead.name}`, `In the lead: ${ahead.name}`) : L("Semana nueva", "New week")}
              {data ? L(` · cierra en ${resetsIn(data.endsAt, Date.now())}`, ` · closes in ${resetsIn(data.endsAt, Date.now())}`) : ""}
            </span>
          </span>
          <ChevronDown className={cn("size-5 shrink-0 transition-transform", open && "rotate-180")} aria-hidden="true" />
        </button>
        {onClose ? <CloseButton onClick={onClose} label={L("Cerrar la novedad", "Close the news")} className="mr-1.5 size-8" /> : null}
      </div>
      {open ? (
        <div className="flex flex-col gap-2 border-t-2 border-ink px-2.5 py-2 text-[13px] leading-snug">
          <ul className="flex list-disc flex-col gap-1 pl-4">
            {weekly.text.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <AgendaButton from="novedad" named className="min-h-11 w-full px-2 py-1.5 text-[13px]" />
          {won ? (
            <p className="flex items-center gap-1.5 font-semibold">
              <Trophy className="size-4 shrink-0 fill-accent" aria-hidden="true" />
              {L("Ganó la semana pasada", "Last week's winner")}: {won.name}, {formatPoints(won.best)}
            </p>
          ) : null}
          {ahead ? (
            <p>
              {L("Esta semana va ganando", "This week's leader is")} <strong>{ahead.name}</strong> {L("con", "with")} {formatPoints(ahead.best)}.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
