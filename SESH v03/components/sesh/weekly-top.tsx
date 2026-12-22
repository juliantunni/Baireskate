"use client";

import { useState, useSyncExternalStore } from "react";
import useSWR from "swr";
import { Crown, Trophy } from "lucide-react";
import { legacy } from "@/lib/legacy/client";
import { champion, monthName } from "@/lib/legacy/champion";
import type { MonthPrize, WeeklyEntry, WeeklyTop as WeeklyTopData } from "@/lib/legacy/types";
import { cn } from "@/lib/utils";
import { GbcPanel } from "./ui/pixel";
import { formatPoints } from "./use-hud";

export const fetchTop = async (url: string): Promise<WeeklyTopData> => {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as WeeklyTopData;
};

export function resetsIn(endsAt: number, now: number): string {
  const ms = Math.max(0, endsAt - now);
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor((ms % 86_400_000) / 3_600_000);
  if (days > 0) return `${days}d ${hours}h`;
  const minutes = Math.max(1, Math.floor((ms % 3_600_000) / 60_000));
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}


/** "$120 + 50 prestigio" */
function prizeText(p: MonthPrize): string {
  return p.prestige ? `$${p.coins} + ${p.prestige} prestigio` : `$${p.coins}`;
}

/** The week's skaters by biggest combo (all of them, scrolling; the top 5 score points for the month); it starts over every Monday. With a tab for the month's five, and what the top 3 win. */
/** `menu`: bare on the start screen's paper (no panel), each row its own card. */
export function WeeklyTop({ className, variant = "panel", initial = "week" }: { className?: string; variant?: "panel" | "menu"; initial?: "week" | "month" }) {
  const menu = variant === "menu";
  const Frame = menu ? "section" : GbcPanel;
  const [tab, setTab] = useState<"week" | "month">(initial);
  const week = useSWR("/api/park?top=1", fetchTop, { refreshInterval: 30_000, revalidateOnFocus: true });
  const monthly = useSyncExternalStore(champion.subscribe, champion.get, () => null);
  const monthFailed = useSyncExternalStore(champion.subscribe, champion.error, () => false);
  const month = tab === "month";
  const data: { endsAt: number; total?: number; top: (WeeklyEntry & { prize?: MonthPrize | null; wins?: number })[] } | undefined = month ? (monthly ?? undefined) : week.data;
  const error = month ? monthFailed : week.error;
  const isLoading = month ? !monthly && !monthFailed : week.isLoading;
  // (re-read when the profile answers, so your own row lights up)
  useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const mine = legacy.myTag;

  return (
    <Frame className={cn("flex flex-col gap-3", !menu && "p-4", className)}>
      <div className="flex flex-col gap-1">
        <div className={cn("flex items-center justify-between gap-2", menu && "flex-col")}>
          <h2 className={cn("font-display uppercase tracking-wide", menu ? "hud-ink text-xl leading-none text-white" : "text-xs leading-relaxed")}>{menu ? "Rank" : month ? "Top 5 del mes" : "Top de la semana"}</h2>
          <div className="flex shrink-0 gap-1" role="tablist" aria-label="Ranking">
            {(["week", "month"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={cn("tap-area rounded-md border-2 border-ink px-2 py-1 font-display text-[11px] uppercase leading-none", tab === t ? "bg-secondary text-secondary-foreground" : "bg-card text-muted-foreground")}
              >
                {t === "week" ? "Semana" : "Mes"}
              </button>
            ))}
          </div>
        </div>
        <p className={cn("text-xs leading-snug", menu ? "text-center text-white/80" : "text-muted-foreground")}>
          {month
            ? data
              ? `Cierra en ${resetsIn(data.endsAt, Date.now())}. Se suman los puntos del top 5 de cada semana. Premio para los 3 primeros; el 1º se lleva la placa de campeón.`
              : "Se suman los puntos del top 5 de cada semana."
            : data
              ? `Se reinicia en ${resetsIn(data.endsAt, Date.now())} (lunes 00:00). El top 5 suma puntos para el mes.`
              : "Se reinicia todos los lunes a las 00:00. El top 5 suma puntos para el mes."}
        </p>
        {month && monthly?.champion ? (
          <p className={cn("flex items-center gap-1.5 text-xs font-semibold leading-snug", menu && "justify-center text-white")}>
            <Trophy className="size-3.5 shrink-0 fill-accent text-ink" aria-hidden="true" />
            Campeón de {monthName(monthly.champion.month)}: {monthly.champion.name}
          </p>
        ) : null}
      </div>

      {isLoading && !data ? (
        <p className={cn("text-sm leading-relaxed", menu ? "text-center text-white/80" : "text-muted-foreground")}>Cargando ranking…</p>
      ) : error && !data ? (
        <p className={cn("text-sm leading-relaxed", menu ? "text-center text-white/80" : "text-muted-foreground")}>No se pudo cargar el ranking.</p>
      ) : !data || data.top.length === 0 ? (
        <p className={cn("text-sm leading-relaxed", menu ? "text-center text-white/80" : "text-muted-foreground")}>{month ? "Nadie patinó este mes todavía." : "Nadie patinó esta semana todavía. El primer combo se lleva la corona."}</p>
      ) : (
        <ol className={cn("flex flex-col overflow-y-auto", !month && (menu ? "max-h-[15rem] pr-2" : "max-h-[22rem] pr-1"), menu ? "gap-2.5" : "gap-1.5")} aria-label={month ? "Mejores skaters del mes" : "Mejores skaters de la semana"}>
          {data.top.map((entry, i) => {
            const self = mine !== "" && entry.tag === mine;
            return (
              <li
                key={entry.tag}
                className={cn(
                  "flex items-center gap-2 border-ink",
                  menu ? "rounded-lg border-[3px] px-3 py-2.5 shadow-[3px_3px_0_0_var(--ink)]" : "rounded-lg border-2 px-2 py-1.5",
                  self ? "bg-secondary text-secondary-foreground" : "bg-card text-card-foreground",
                )}
              >
                <span className="flex w-5 shrink-0 justify-center font-display text-[13px] leading-none tabular-nums">
                  {i === 0 ? (
                    <>
                      <Crown className="size-4 fill-accent text-ink" aria-hidden="true" />
                      <span className="sr-only">1</span>
                    </>
                  ) : (
                    i + 1
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-bold leading-snug">
                    {entry.name}
                    {self ? <span className="font-normal text-muted-foreground"> (vos)</span> : null}
                  </span>
                  {entry.prize || (!month && entry.points) ? (
                    <span className="text-xs leading-snug text-muted-foreground">
                      {[entry.prize ? prizeText(entry.prize) : "", !month && entry.points ? `+${entry.points} pts al mes` : ""].filter(Boolean).join(" · ")}
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 font-display text-[13px] leading-none tabular-nums">{month ? `${entry.points ?? 0} pts` : formatPoints(entry.best)}</span>
              </li>
            );
          })}
        </ol>
      )}
    </Frame>
  );
}
