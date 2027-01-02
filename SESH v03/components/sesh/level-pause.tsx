"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { LevelInfo } from "@/lib/server/levels";
import { LEVEL, levelStart } from "@/lib/skate/level";
import { CHARACTERS, prefs } from "@/lib/skate/prefs";
import { session } from "@/lib/skate/session";
import { AREAS } from "@/lib/skate/world";
import { PixelButton } from "./ui/pixel";

const SELECT = "min-h-11 w-full min-w-0 rounded-lg border-[3px] border-ink bg-card px-2 text-base";

/** In a level's pause: another level, another start, another rider. */
export function LevelPause() {
  const [levels, setLevels] = useState<Pick<LevelInfo, "id" | "name">[]>(LEVEL ? [LEVEL] : []);
  const { character } = useSyncExternalStore(prefs.subscribe, prefs.get, prefs.get);
  useEffect(() => {
    void fetch("/api/admin/levels", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ levels: LevelInfo[] }>) : null))
      .then((r) => r && setLevels(r.levels))
      .catch(() => undefined);
  }, []);
  if (!LEVEL) return null;
  const turn = (step: number) => {
    const i = CHARACTERS.findIndex((c) => c.id === character);
    prefs.set({ character: CHARACTERS[(i + step + CHARACTERS.length) % CHARACTERS.length]!.id });
  };
  return (
    <div className="col-span-2 flex flex-col gap-2">
      <label className="flex flex-col gap-1">
        <span className="font-display text-[12px] uppercase leading-none">Nivel</span>
        {/* (loaded afresh: the map is built as the game's code loads) */}
        <select className={SELECT} value={LEVEL.id} onChange={(e) => window.location.assign(e.target.value ? `/admin/nivel?id=${encodeURIComponent(e.target.value)}` : "/")}>
          <option value="">Villa Luro</option>
          {levels.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      {AREAS.length > 1 ? (
        <label className="flex flex-col gap-1">
          <span className="font-display text-[12px] uppercase leading-none">Inicio</span>
          <select
            className={SELECT}
            value={levelStart.index}
            onChange={(e) => {
              levelStart.index = Number(e.target.value);
              session.start();
            }}
          >
            {AREAS.map((a, i) => (
              <option key={a.id} value={i}>
                {i + 1}. {a.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="flex items-center gap-2" role="group" aria-label="Personaje">
        <PixelButton tone="paper" className="px-3" onClick={() => turn(-1)} aria-label="Personaje anterior">
          ◀
        </PixelButton>
        <span className="flex-1 text-center font-display text-[13px] uppercase">Personaje</span>
        <PixelButton tone="paper" className="px-3" onClick={() => turn(1)} aria-label="Personaje siguiente">
          ▶
        </PixelButton>
      </div>
      <p className="text-sm leading-snug text-muted-foreground">Acá nada cuenta: ni monedas, ni logros, ni récords. Los graffitis duran hasta que salís.</p>
    </div>
  );
}
