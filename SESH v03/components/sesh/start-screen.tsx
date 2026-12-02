"use client";

import { useState, useSyncExternalStore } from "react";
import { controls } from "@/lib/skate/input";
import { CHARACTERS, DEFAULT_PREFS, STANCES, TIMES, prefs, type Prefs } from "@/lib/skate/prefs";
import { session } from "@/lib/skate/session";
import { cn } from "@/lib/utils";
import { HowToPlay } from "./how-to-play";
import { GbcPanel, PixelButton } from "./ui/pixel";

/** One row of choices (segmented buttons). */
function Choice<K extends keyof Prefs>({ label, field, options, value }: { label: string; field: K; options: readonly { id: Prefs[K]; name: string }[]; value: Prefs[K] }) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 font-display text-[8px] uppercase leading-none text-muted-foreground">{label}</legend>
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
                "rounded-sm border-4 border-ink px-1 py-1.5 text-center font-display text-[8px] uppercase leading-relaxed",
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

/** Title card: who rides, their stance, the time of day; Skate, and How to play. */
export function StartScreen() {
  const [help, setHelp] = useState(false);
  const current = useSyncExternalStore(prefs.subscribe, prefs.get, () => DEFAULT_PREFS);

  return (
    <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-ink/55 p-4">
      <GbcPanel className="flex max-h-[calc(100dvh-2rem)] w-full max-w-xs flex-col gap-4 overflow-y-auto p-5">
        <div className="flex flex-col items-center gap-2 text-center">
          <h1 className="font-display text-3xl leading-none tracking-wider text-primary [text-shadow:3px_3px_0_var(--ink)]">SESH</h1>
          <p className="text-sm leading-snug">Villa Luro. 3 minutos para armar las mejores líneas.</p>
        </div>

        <div className="flex flex-col gap-3">
          <Choice label="Personaje" field="character" options={CHARACTERS} value={current.character} />
          <Choice label="Stance" field="stance" options={STANCES} value={current.stance} />
          <Choice label="Horario" field="time" options={TIMES} value={current.time} />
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
          <PixelButton tone="paper" onClick={() => setHelp(true)}>
            Cómo jugar
          </PixelButton>
        </div>
      </GbcPanel>
      {help ? <HowToPlay onClose={() => setHelp(false)} /> : null}
    </div>
  );
}
