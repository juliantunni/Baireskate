"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { legacy } from "@/lib/legacy/client";
import { controls } from "@/lib/skate/input";
import { CHARACTERS, DEFAULT_PREFS, NAME_MAX, STANCES, START_AREAS, TIMES, prefs, type Prefs } from "@/lib/skate/prefs";
import { session } from "@/lib/skate/session";
import { cn } from "@/lib/utils";
import { BoardTuner } from "./board-tuner";
import { HowToPlay } from "./how-to-play";
import { RiderPreview } from "./rider-preview";
import { GbcPanel, PixelButton } from "./ui/pixel";
import { WeeklyTop } from "./weekly-top";

/** One row of choices (segmented buttons). */
function Choice<K extends keyof Prefs>({ label, field, options, value }: { label: string; field: K; options: readonly { id: Prefs[K]; name: string }[]; value: Prefs[K] }) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 font-display text-[11px] uppercase leading-none text-muted-foreground">{label}</legend>
      <div className={cn("grid gap-1.5", options.length === 4 ? "grid-cols-2" : options.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
        {options.map((option) => {
          const active = option.id === value;
          return (
            <button
              key={String(option.id)}
              type="button"
              aria-pressed={active}
              onClick={() => prefs.set({ [field]: option.id } as Partial<Prefs>)}
              className={cn(
                "rounded-lg border-[3px] border-ink px-1 py-1.5 text-center font-display text-[11px] uppercase leading-relaxed",
                active ? "bg-secondary text-secondary-foreground" : "bg-card text-muted-foreground",
              )}
            >
              {option.name}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Title card: who rides (shown turning with their board), their stance, the time of day, where to start; Skate, Tune your board, How to play. */
export function StartScreen() {
  const [help, setHelp] = useState(false);
  const [tuning, setTuning] = useState(false);
  const current = useSyncExternalStore(prefs.subscribe, prefs.get, () => DEFAULT_PREFS);
  const park = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const board = park.boards.find((b) => b.id === park.activeBoard) ?? park.boards[0]!;
  // Your boards come from the park server.
  useEffect(() => legacy.start(), []);

  return (
    <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-ink/55 p-4">
      <div className="flex max-h-[calc(100dvh-2rem)] w-full max-w-xs flex-col gap-3 overflow-y-auto md:max-w-[38rem] md:flex-row md:items-start md:overflow-visible">
      <GbcPanel className="flex w-full max-w-xs shrink-0 flex-col gap-4 p-5 md:max-h-[calc(100dvh-2rem)] md:overflow-y-auto">
        <div className="flex flex-col items-center gap-2 text-center">
          <h1 className="py-1 font-[family-name:var(--font-rubik)] text-6xl font-bold leading-none text-black">SESH</h1>
          <p className="text-sm leading-snug">Villa Luro. Sesión libre online: armá las mejores líneas con los que estén patinando.</p>
        </div>

        <RiderPreview character={current.character} board={board} className="-my-1 h-44" />

        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="sesh-name" className="font-display text-[11px] uppercase leading-none text-muted-foreground">
              Tu nombre
            </label>
            <input
              id="sesh-name"
              value={current.name}
              maxLength={NAME_MAX}
              autoComplete="nickname"
              placeholder="Skater"
              onChange={(event) => prefs.set({ name: event.target.value })}
              onBlur={() => prefs.set({ name: current.name.trim() })}
              className="rounded-lg border-[3px] border-ink bg-card px-2 py-1.5 text-sm leading-relaxed text-card-foreground outline-none placeholder:text-muted-foreground focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim shadow-[3px_3px_0_0_var(--ink)]"
            />
          </div>
          <Choice label="Personaje" field="character" options={CHARACTERS} value={current.character} />
          <Choice label="Stance" field="stance" options={STANCES} value={current.stance} />
          <Choice label="Horario" field="time" options={TIMES} value={current.time} />
          <Choice label="Arrancar en" field="area" options={START_AREAS} value={current.area} />
        </div>

        <div className="flex flex-col gap-2">
          <PixelButton
            autoFocus
            onClick={() => {
              // Ask for motion access inside the tap on touch devices (iOS requirement).
              if (controls.gyro === "off" && window.matchMedia("(pointer: coarse)").matches) void controls.enableGyro();
              session.start();
            }}
          >
            Patinar
          </PixelButton>
          <PixelButton tone="paper" onClick={() => session.watch()}>
            Mirar (espectador)
          </PixelButton>
          <PixelButton tone="paper" onClick={() => setTuning(true)}>
            Tunear tabla
          </PixelButton>
          <PixelButton tone="paper" onClick={() => setHelp(true)}>
            Cómo jugar
          </PixelButton>
        </div>
      </GbcPanel>
      <WeeklyTop className="shrink-0 md:max-h-[calc(100dvh-2rem)] md:flex-1 md:overflow-y-auto" />
      </div>
      {help ? <HowToPlay onClose={() => setHelp(false)} /> : null}
      {tuning ? <BoardTuner onClose={() => setTuning(false)} /> : null}
    </div>
  );
}
