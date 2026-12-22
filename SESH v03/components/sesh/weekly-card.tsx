"use client";

import { useState, useSyncExternalStore } from "react";
import useSWR from "swr";
import { ChevronDown, Trophy } from "lucide-react";
import type { WeeklyTop } from "@/lib/legacy/types";
import { news } from "@/lib/news";
import { cn } from "@/lib/utils";
import { WEEKLY } from "@/lib/weekly";
import { fetchTop, resetsIn } from "./weekly-top";
import { formatPoints } from "./use-hud";

/**
 * The week's news (lib/weekly.ts): one line until it's tapped, then what's new, who won last week (or
 * who's ahead in this one) and when it closes. `NUEVO` until it's been opened.
 */
export function WeeklyCard({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  useSyncExternalStore(news.subscribe, news.get, () => 0);
  const fresh = !news.isRead(WEEKLY.id);
  const { data } = useSWR<WeeklyTop>("/api/park?top=1", fetchTop, { refreshInterval: 30_000 });
  const won = data?.last ?? null;
  const ahead = data?.top[0] ?? null;
  const toggle = () => {
    if (!open) news.readUpdate(WEEKLY.id);
    setOpen(!open);
  };
  return (
    <section className={cn("rounded-lg border-[3px] border-ink bg-[#fff3b0] text-ink shadow-[3px_3px_0_0_var(--ink)]", className)} aria-label="Novedad de la semana">
      <button type="button" onClick={toggle} aria-expanded={open} className="flex min-h-11 w-full items-center gap-2 px-2.5 py-1.5 text-left focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim">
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
