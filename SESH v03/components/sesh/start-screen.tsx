"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import useSWR from "swr";
import { ChevronLeft, ChevronRight, Lock, LockOpen, Users } from "lucide-react";
import { levelOf } from "@/lib/comp/prestige";
import { legacy } from "@/lib/legacy/client";
import { menuMusic } from "@/lib/skate/audio/menu-music";
import { ownsSkin, skinOf } from "@/lib/legacy/unlocks";
import { controls } from "@/lib/skate/input";
import { CHARACTERS, DEFAULT_PREFS, NAME_MAX, STANCES, START_AREAS, prefs } from "@/lib/skate/prefs";
import { session } from "@/lib/skate/session";
import { cn } from "@/lib/utils";
import { HowToPlay } from "./how-to-play";
import { RiderPreview } from "./rider-preview";
import { PixelButton } from "./ui/pixel";
import { formatPoints } from "./use-hud";
import { WeeklyTop } from "./weekly-top";

const fetchOnline = async (url: string): Promise<number | null> => {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return null;
  return ((await res.json()) as { players: number | null }).players;
};

/**
 * Title card: the logo, your name and level, who rides (everyone starts as the
 * cockroach; the others are bought with coins), your coins and best combo,
 * your stance; Skate, Watch, How to play; the week's top five.
 */
export function StartScreen() {
  const [help, setHelp] = useState(false);
  const current = useSyncExternalStore(prefs.subscribe, prefs.get, () => DEFAULT_PREFS);
  const park = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const board = park.boards.find((b) => b.id === park.activeBoard) ?? park.boards[0]!;
  const { data: online } = useSWR("/api/online", fetchOnline, { refreshInterval: 20_000 });
  const [viewing, setViewing] = useState(() => Math.max(0, CHARACTERS.findIndex((c) => c.id === current.character)));
  const [buying, setBuying] = useState(false);
  const [buyError, setBuyError] = useState<string | null>(null);
  // Your coins, skins and boards come from the park server.
  useEffect(() => legacy.start(), []);
  // The soundtrack, while you're here.
  useEffect(() => {
    menuMusic.set(true);
    return () => menuMusic.set(false);
  }, []);

  const loaded = park.coins !== null;
  const shown = CHARACTERS[viewing]!;
  const unlocked = ownsSkin(park.owned, shown.id);
  const skin = skinOf(shown.id);

  // A character that isn't yours (or not yet known to be): back to the cockroach.
  useEffect(() => {
    if (loaded && !ownsSkin(park.owned, current.character)) {
      prefs.set({ character: "cucaracha" });
      setViewing(0);
    }
  }, [loaded, park.owned, current.character]);

  const browse = (step: number) => {
    const next = (viewing + step + CHARACTERS.length) % CHARACTERS.length;
    setViewing(next);
    setBuyError(null);
    const id = CHARACTERS[next]!.id;
    if (ownsSkin(park.owned, id)) prefs.set({ character: id });
  };

  const buy = async () => {
    if (!skin) return;
    setBuying(true);
    setBuyError(null);
    const error = await legacy.buy(skin.id);
    setBuying(false);
    if (error) setBuyError(error);
    else prefs.set({ character: shown.id });
  };

  const skate = () => {
    // Only a character that's yours. Everyone starts at the entrance, by Christian (there's no area pick any more).
    if (!ownsSkin(park.owned, current.character)) prefs.set({ character: "cucaracha" });
    if (current.area !== START_AREAS[0]?.id) prefs.set({ area: START_AREAS[0]!.id });
    // Ask for motion access inside the tap on touch devices (iOS requirement).
    if (controls.gyro === "off" && window.matchMedia("(pointer: coarse)").matches) void controls.enableGyro();
    session.start();
  };

  return (
    <div className="pointer-events-auto absolute inset-0 z-20 overflow-y-auto bg-card text-card-foreground">
      <div aria-hidden="true" className="menu-halftone pointer-events-none fixed inset-0" />
      <div className="relative mx-auto flex w-full max-w-xs flex-col gap-5 px-4 pb-8 pt-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/sesh-logo.svg" alt="SESH" width={623} height={209} className="h-auto w-full" />

        <label className="flex items-center gap-2 rounded-lg border-[3px] border-ink bg-card px-3 py-2 shadow-[3px_3px_0_0_var(--ink)] focus-within:outline-4 focus-within:outline-offset-2 focus-within:outline-trim">
          <span className="sr-only">Tu nombre</span>
          <input
            id="sesh-name"
            value={current.name}
            maxLength={NAME_MAX}
            autoComplete="nickname"
            placeholder="Tu nombre"
            onChange={(event) => prefs.set({ name: event.target.value })}
            onBlur={() => prefs.set({ name: current.name.trim() })}
            className="min-w-0 flex-1 bg-transparent text-base leading-relaxed outline-none placeholder:text-muted-foreground"
          />
          <span className="shrink-0 font-display text-sm text-muted-foreground" title="Tu nivel (sube ganando competencias)">
            Lv. {levelOf(park.prestige)}
          </span>
        </label>

        <div className="grid grid-cols-[1fr_auto] gap-3">
          <div className="relative overflow-hidden rounded-lg border-[3px] border-ink bg-[linear-gradient(#e4e2dd_0_52%,#bdbab4_52%_100%)] shadow-[3px_3px_0_0_var(--ink)]">
            <RiderPreview character={shown.id} board={board} riderOnly goofy={current.stance === "goofy"} className={cn("h-40", !unlocked && "brightness-[0.35] grayscale")} />
            <span className="sr-only" aria-live="polite">
              {shown.name}
              {unlocked ? "" : " (bloqueado)"}
            </span>
            <button type="button" onClick={() => browse(-1)} aria-label="Personaje anterior" className="absolute left-0 top-1/2 flex h-12 w-8 -translate-y-1/2 items-center justify-center text-muted-foreground hover:text-ink">
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => browse(1)} aria-label="Personaje siguiente" className="absolute right-0 top-1/2 flex h-12 w-8 -translate-y-1/2 items-center justify-center text-muted-foreground hover:text-ink">
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
            {!unlocked && skin ? (
              <div className="absolute inset-x-2 bottom-2 flex flex-col items-center gap-1">
                <span className="hud-ink flex items-center gap-1 font-display text-xs uppercase leading-none text-card">
                  <Lock className="size-3.5" aria-hidden="true" />
                  {shown.name}
                </span>
                <button
                  type="button"
                  disabled={buying || !loaded || (park.coins ?? 0) < skin.price}
                  onClick={() => void buy()}
                  className="w-full rounded-md border-[3px] border-ink bg-accent px-2 py-1 font-display text-[11px] uppercase leading-none shadow-[2px_2px_0_0_var(--ink)] disabled:opacity-70"
                >
                  {buying ? (
                    "…"
                  ) : (
                    <span className="flex items-center justify-center gap-1.5">
                      <LockOpen className="size-3.5" aria-hidden="true" />
                      <span className="sr-only">Desbloquear por</span>${formatPoints(skin.price)}
                    </span>
                  )}
                </button>
              </div>
            ) : null}
          </div>

          <div className="flex w-[7.25rem] flex-col gap-2">
            <span className="hud-ink font-display text-3xl leading-none tabular-nums text-[#7ad35a]">
              ${park.coins === null ? "…" : formatPoints(park.coins)}
              <span className="sr-only"> monedas</span>
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="font-display text-[10px] uppercase leading-none">Máx. combo</span>
              <span className="hud-ink font-display text-2xl leading-none tabular-nums text-primary">{formatPoints(park.bestCombo)}</span>
            </span>
            <div className="mt-3 flex flex-1 flex-col gap-2" role="group" aria-label="Stance">
              {STANCES.map((option) => {
                const active = option.id === current.stance;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => prefs.set({ stance: option.id })}
                    className={cn(
                      "flex-1 rounded-md border-[3px] border-ink py-1 font-display text-[11px] uppercase leading-none shadow-[2px_2px_0_0_var(--ink)]",
                      active ? "bg-secondary text-secondary-foreground" : "bg-card text-muted-foreground",
                    )}
                  >
                    {option.name}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        {buyError ? (
          <p className="-mt-3 text-sm leading-snug text-destructive" role="alert">
            {buyError}
          </p>
        ) : !unlocked && skin && loaded && (park.coins ?? 0) < skin.price ? (
          <p className="-mt-3 text-xs leading-snug text-muted-foreground">Te faltan ${formatPoints(skin.price - (park.coins ?? 0))}. Los combos de más de 300 puntos pagan monedas.</p>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <PixelButton autoFocus onClick={skate} className="py-3.5 text-[15px]">
            Patinar
          </PixelButton>
          <PixelButton tone="paper" onClick={() => session.watch()} className="flex-row gap-2 px-2 py-2">
            <Users className="size-5 shrink-0" aria-hidden="true" />
            <span className="flex flex-col items-start gap-0.5">
              <span className="text-[15px] leading-none">Mirar</span>
              <span className="text-[9px] leading-none text-muted-foreground">{typeof online === "number" ? `${online} jug. online` : "espectador"}</span>
            </span>
          </PixelButton>
        </div>
        <PixelButton tone="paper" onClick={() => setHelp(true)}>
          Cómo jugar
        </PixelButton>

        <WeeklyTop variant="menu" className="mt-2" />
      </div>
      {help ? <HowToPlay onClose={() => setHelp(false)} /> : null}
    </div>
  );
}
