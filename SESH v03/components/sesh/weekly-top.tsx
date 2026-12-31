"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import useSWR from "swr";
import { Crown, Trophy } from "lucide-react";
import { legacy } from "@/lib/legacy/client";
import { champion, monthName } from "@/lib/legacy/champion";
import type { MonthPrize, WeeklyEntry, WeeklyTop as WeeklyTopData } from "@/lib/legacy/types";
import { cn } from "@/lib/utils";
import { CloseButton } from "./ui/close-button";
import { GbcPanel, PanelTitle } from "./ui/pixel";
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

/** The ranking in a pop-up. Esc, the X or a tap outside closes it. */
export function RankPopup({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div data-pad-menu role="dialog" aria-modal="true" aria-labelledby="rank-title" className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-ink/70 p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <WeeklyTop onClose={onClose} className="max-h-full w-full max-w-sm overflow-y-auto" />
    </div>
  );
}

/** The week's skaters by biggest combo (all of them, scrolling; the top 5 score points for the month); it starts over every Monday. With a tab for the month's five, and what the top 3 win. */
/** `menu`: bare on a panel of someone else's, each row its own card. `onClose`: a pop-up, with its close button. */
export function WeeklyTop({ className, variant = "panel", initial = "week", onClose }: { className?: string; variant?: "panel" | "menu"; initial?: "week" | "month"; onClose?: () => void }) {
  const menu = variant === "menu";
  const Frame = menu ? "section" : GbcPanel;
  const [tab, setTab] = useState<"week" | "month">(initial);
  const week = useSWR("/api/park?top=1", fetchTop, { refreshInterval: 120_000, revalidateOnFocus: true });
  const monthly = useSyncExternalStore(champion.subscribe, champion.get, () => null);
  const monthFailed = useSyncExternalStore(champion.subscribe, champion.error, () => false);
  const month = tab === "month";
  const data: { endsAt: number; total?: number; top: (WeeklyEntry & { prize?: MonthPrize | null; wins?: number })[] } | undefined = month ? (monthly ?? undefined) : week.data;
  const error = month ? monthFailed : week.error;
  const isLoading = month ? !monthly && !monthFailed : week.isLoading;
  // (re-read when the profile answers, so your own row lights up)
  useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const mine = legacy.myTag;
  // The month's last days, when the week going on already counts for the next one (it ends in it): the places are set.
  const settled = month && !!data && !!week.data && data.endsAt < week.data.endsAt;

  return (
    <Frame className={cn("flex flex-col gap-3", !menu && "p-4", className)}>
      <div className="flex flex-col gap-1">
        {onClose ? (
          <div className="mb-1 flex items-center justify-between gap-2">
            <PanelTitle id="rank-title">Rank</PanelTitle>
            <CloseButton onClick={onClose} />
          </div>
        ) : null}
        <div className={"flex items-center justify-between gap-2"}>
          <h2 className={cn("font-display uppercase tracking-wide", menu ? "text-[13px] leading-relaxed" : "text-xs leading-relaxed")}>{month ? "Top 5 del mes" : "Top de la semana"}</h2>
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
        <p className={"text-xs leading-snug text-muted-foreground"}>
          {month
            ? settled
              ? `Puestos definidos: el podio sale en ${resetsIn(data.endsAt, Date.now())}. Los combos de esta semana ya suman para el mes que viene.`
              : data
              ? `Cierra en ${resetsIn(data.endsAt, Date.now())}. Se suman los puntos del top 5 de cada semana que termina en el mes. Premio para los 3 primeros; el 1º se lleva la placa de campeón y usa la coronita hasta que cierre el mes siguiente.`
              : "Se suman los puntos del top 5 de cada semana."
            : data
              ? `Se reinicia en ${resetsIn(data.endsAt, Date.now())} (lunes 00:00).`
              : "Se reinicia todos los lunes a las 00:00."}
        </p>
        {month && monthly?.champion ? (
          <p className={"flex items-center gap-1.5 text-xs font-semibold leading-snug"}>
            <Trophy className="size-3.5 shrink-0 fill-accent text-ink" aria-hidden="true" />
            Campeón de {monthName(monthly.champion.month)}: {monthly.champion.name}
          </p>
        ) : null}
      </div>

      {isLoading && !data ? (
        <p className={"text-sm leading-relaxed text-muted-foreground"}>Cargando ranking…</p>
      ) : error && !data ? (
        <p className={"text-sm leading-relaxed text-muted-foreground"}>No se pudo cargar el ranking.</p>
      ) : !data || data.top.length === 0 ? (
        <p className={"text-sm leading-relaxed text-muted-foreground"}>{month ? "Nadie patinó este mes todavía." : "Nadie patinó esta semana todavía. El primer combo se lleva la corona."}</p>
      ) : (
        <ol className={cn("flex flex-col overflow-y-auto", !month && (menu ? "max-h-[15rem] pr-2" : onClose ? "pr-1" : "max-h-[22rem] pr-1"), menu ? "gap-2.5" : "gap-1.5")} aria-label={month ? "Mejores skaters del mes" : "Mejores skaters de la semana"}>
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
                  {entry.prize ? <span className="text-xs leading-snug text-muted-foreground">{prizeText(entry.prize)}</span> : null}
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
