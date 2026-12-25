"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, Crown, LoaderCircle, Mic, MicOff, Trophy, Users, Volume2, VolumeX } from "lucide-react";
import { levelOf } from "@/lib/comp/prestige";
import { legacy } from "@/lib/legacy/client";
import { champion } from "@/lib/legacy/champion";
import { blocked } from "@/lib/multiplayer/block";
import { net } from "@/lib/multiplayer/net";
import { playerMenu } from "@/lib/multiplayer/player-menu";
import { voice } from "@/lib/multiplayer/voice";
import { DEFAULT_PREFS, prefs } from "@/lib/skate/prefs";
import { cn } from "@/lib/utils";
import { nextSesh } from "@/lib/weekly";
import { formatPoints, useHud } from "./use-hud";

interface Row {
  id: string;
  tag: string;
  name: string;
  best: number;
  voice: boolean;
  self: boolean;
  lvl: number;
}

const PILL = "rounded-lg border-2 border-ink bg-card/90 text-card-foreground";

/** Turns your voice chat (microphone and hearing the others) on or off. A square button in the HUD's right column. */
export function VoiceToggle({ className }: { className: string }) {
  const state = useSyncExternalStore(voice.subscribe, voice.get, voice.get);
  const label = state.on ? "Apagar chat de voz" : "Activar chat de voz (te escuchan todos en el park)";
  return (
    <button
      type="button"
      onClick={() => voice.toggle()}
      aria-label={label}
      title={state.on ? "Chat de voz: activado" : "Chat de voz: apagado"}
      aria-pressed={state.on}
      disabled={state.starting}
      className={cn(className, state.on && "bg-accent text-accent-foreground")}
    >
      {state.starting ? (
        <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />
      ) : state.on ? (
        <Mic className="size-5" aria-hidden="true" />
      ) : (
        <MicOff className="size-5" aria-hidden="true" />
      )}
    </button>
  );
}

/** "N online": opens the list of who's riding, biggest combo first (the best one wears the crown). */
export function OnlinePlayers() {
  const view = useSyncExternalStore(net.subscribe, net.get, net.get);
  const me = useSyncExternalStore(prefs.subscribe, prefs.get, () => DEFAULT_PREFS);
  const talk = useSyncExternalStore(voice.subscribe, voice.get, voice.get);
  const profile = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const monthly = useSyncExternalStore(champion.subscribe, champion.get, () => null);
  const blockedList = useSyncExternalStore(blocked.subscribe, blocked.get, blocked.get);
  const { bestLine } = useHud();
  const [open, setOpen] = useState(false);
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);
  const online = view.status === "online";

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", escape);
    };
  }, [open]);

  useEffect(() => {
    if (!online) setOpen(false);
  }, [online]);

  if (!online) {
    return (
      <div className={cn(PILL, "flex items-center gap-1.5 px-2 py-1")} role="status">
        <Users className="size-3.5" aria-hidden="true" />
        <span className="font-display text-[11px] uppercase leading-none">{view.status === "full" ? "Parque lleno" : "Conectando…"}</span>
      </div>
    );
  }

  const when = open ? nextSesh() : null;
  const champTag = monthly?.champion?.tag ?? "";
  const rows: Row[] = [
    { id: net.id || "self", tag: legacy.myTag, name: me.name.trim() || "Skater", best: bestLine, voice: talk.on, self: true, lvl: levelOf(profile.prestige) },
    ...view.roster.map((p) => ({ ...p, self: false })),
  ].sort((a, b) => b.best - a.best);

  return (
    <div ref={box} className="relative flex flex-col items-start gap-1.5">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={listId}
          aria-label={`${view.count} online. Ver jugadores`}
          className={cn(
            PILL,
            "tap-area pointer-events-auto flex h-6 items-center gap-1 px-1.5 focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim",
          )}
        >
          <Users className="size-3.5" aria-hidden="true" />
          <span className="font-display text-[11px] uppercase leading-none tabular-nums">{view.count}</span>
          <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden="true" />
        </button>
      </div>
      {talk.error ? (
        <p role="alert" className="rounded-lg bg-ink/75 px-2 py-1 text-xs leading-snug text-card">
          {talk.error}
        </p>
      ) : null}

      {open ? (
        <div
          id={listId}
          className="pointer-events-auto absolute left-0 top-full z-20 mt-1.5 flex w-[min(17rem,70vw)] flex-col rounded-lg border-[3px] border-ink bg-card text-card-foreground shadow-[3px_3px_0_0_var(--ink)]"
        >
          <p className="border-b-4 border-ink px-2 py-1.5 font-display text-[11px] uppercase leading-none text-muted-foreground">
            Mejor combo de cada uno
          </p>
          <ol className="flex max-h-[min(16rem,50dvh)] flex-col overflow-y-auto py-1" aria-label="Jugadores online, de mayor a menor combo">
            {rows.map((row, i) => {
              const crowned = i === 0 && row.best > 0;
              const muted = !row.self && talk.muted.includes(row.tag);
              return (
                <li key={row.id} className={cn("flex min-h-11 items-center gap-2 px-2", row.self && "bg-secondary text-secondary-foreground")}>
                  <span className="flex w-4 shrink-0 justify-center">
                    {crowned ? (
                      <>
                        <Crown className="size-4 fill-accent text-ink" aria-hidden="true" />
                        <span className="sr-only">Mejor del park:</span>
                      </>
                    ) : null}
                  </span>
                  {row.self ? (
                    <span className="min-w-0 flex-1 truncate text-sm leading-relaxed">
                      {row.name}
                      {row.tag && row.tag === champTag ? <ChampMark /> : null}
                      <span className="text-muted-foreground"> (vos)</span>
                      {row.lvl > 1 ? <span className="font-display text-[11px] text-muted-foreground"> Nv {row.lvl}</span> : null}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        playerMenu.open({ id: row.id, name: row.name, tag: row.tag });
                        setOpen(false);
                      }}
                      title="Desafiar, ver tabla, mensaje, bloquear"
                      className={cn("min-h-11 min-w-0 flex-1 truncate text-left text-sm leading-relaxed underline decoration-dotted underline-offset-2", blockedList.includes(row.tag) && "line-through opacity-60")}
                    >
                      {row.name}
                      {row.tag && row.tag === champTag ? <ChampMark /> : null}
                      {row.lvl > 1 ? <span className="font-display text-[11px] text-muted-foreground no-underline"> Nv {row.lvl}</span> : null}
                    </button>
                  )}
                  {row.voice ? <Mic className="size-3 shrink-0 text-muted-foreground" aria-label="Con chat de voz" /> : null}
                  <span className="shrink-0 font-display text-[13px] leading-none tabular-nums">{formatPoints(row.best)}</span>
                  {row.self ? (
                    <span className="size-6 shrink-0" aria-hidden="true" />
                  ) : (
                    <button
                      type="button"
                      onClick={() => voice.toggleMute(row.tag)}
                      aria-pressed={muted}
                      aria-label={muted ? `Volver a escuchar a ${row.name}` : `Silenciar a ${row.name}`}
                      title={muted ? "Silenciado (solo para vos)" : "Silenciar (solo para vos)"}
                      disabled={!row.tag}
                      className={cn(
                        "tap-area flex size-6 shrink-0 items-center justify-center rounded-lg border-2 border-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-trim disabled:opacity-40",
                        muted ? "bg-primary text-primary-foreground" : "bg-card text-card-foreground",
                      )}
                    >
                      {muted ? <VolumeX className="size-3.5" aria-hidden="true" /> : <Volume2 className="size-3.5" aria-hidden="true" />}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
          {when ? (
            <p className="border-t-2 border-ink/25 px-2 py-2 text-sm font-semibold leading-tight">{when === "ahora" ? "Hay sesh ahora: quedate, ya caen." : `Próxima sesh: ${when}`}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Last month's champion, by their name. */
function ChampMark() {
  return (
    <span title="Campeón del mes" className="inline-flex align-[-2px]">
      <Trophy className="ml-1 inline size-3.5 fill-accent text-ink" aria-label="Campeón del mes" />
    </span>
  );
}
