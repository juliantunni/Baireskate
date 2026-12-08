"use client";

import { useSyncExternalStore } from "react";
import useSWR from "swr";
import { Crown } from "lucide-react";
import { legacy } from "@/lib/legacy/client";
import type { WeeklyTop as WeeklyTopData } from "@/lib/legacy/types";
import { CHARACTERS } from "@/lib/skate/prefs";
import { cn } from "@/lib/utils";
import { GbcPanel } from "./ui/pixel";
import { formatPoints } from "./use-hud";

const fetchTop = async (url: string): Promise<WeeklyTopData> => {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as WeeklyTopData;
};

function resetsIn(endsAt: number, now: number): string {
  const ms = Math.max(0, endsAt - now);
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor((ms % 86_400_000) / 3_600_000);
  if (days > 0) return `${days}d ${hours}h`;
  const minutes = Math.max(1, Math.floor((ms % 3_600_000) / 60_000));
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

const characterName = (id: string) => CHARACTERS.find((c) => c.id === id)?.name ?? "";

/** The week's five best skaters (biggest combo); it starts over every Monday. */
/** `menu`: bare on the start screen's paper (no panel), each row its own card. */
export function WeeklyTop({ className, variant = "panel" }: { className?: string; variant?: "panel" | "menu" }) {
  const menu = variant === "menu";
  const Frame = menu ? "section" : GbcPanel;
  const { data, error, isLoading } = useSWR("/api/park?top=1", fetchTop, { refreshInterval: 30_000, revalidateOnFocus: true });
  // (re-read when the profile answers, so your own row lights up)
  useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const mine = legacy.myTag;

  return (
    <Frame className={cn("flex flex-col gap-3", !menu && "p-4", className)}>
      <div className="flex flex-col gap-1">
        <h2 className="font-display text-xs uppercase leading-relaxed tracking-wide">Top 5 de la semana</h2>
        <p className="text-xs leading-snug text-muted-foreground">
          {data ? `Se reinicia en ${resetsIn(data.endsAt, Date.now())} (lunes 00:00).` : "Se reinicia todos los lunes a las 00:00."}
        </p>
      </div>

      {isLoading && !data ? (
        <p className="text-sm leading-relaxed text-muted-foreground">Cargando ranking…</p>
      ) : error && !data ? (
        <p className="text-sm leading-relaxed text-muted-foreground">No se pudo cargar el ranking.</p>
      ) : !data || data.top.length === 0 ? (
        <p className="text-sm leading-relaxed text-muted-foreground">Nadie patinó esta semana todavía. El primer combo se lleva la corona.</p>
      ) : (
        <ol className={cn("flex flex-col", menu ? "gap-2.5" : "gap-1.5")} aria-label="Mejores skaters de la semana">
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
                  <span className="text-xs leading-snug text-muted-foreground">{characterName(entry.char)}</span>
                </span>
                <span className="shrink-0 font-display text-[13px] leading-none tabular-nums">{formatPoints(entry.best)}</span>
              </li>
            );
          })}
        </ol>
      )}
    </Frame>
  );
}
