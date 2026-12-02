"use client";

import { useEffect, useState } from "react";
import { controls } from "@/lib/skate/input";
import { ACTIVE_MAP, MAPS } from "@/lib/skate/maps";
import { session } from "@/lib/skate/session";
import { cn } from "@/lib/utils";
import { HowToPlay } from "./how-to-play";
import { GbcPanel, PixelButton } from "./ui/pixel";

/** Title card: the map, Skate, and How to play. Everything else lives in the how-to slides. */
export function StartScreen() {
  // The map comes from the URL, which the server can't see: read it after mount to avoid a hydration mismatch.
  const [activeId, setActiveId] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  useEffect(() => setActiveId(ACTIVE_MAP.id), []);

  return (
    <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-ink/55 p-4">
      <GbcPanel className="flex w-full max-w-xs flex-col gap-5 p-5">
        <div className="flex flex-col items-center gap-2 text-center">
          <h1 className="font-display text-3xl leading-none tracking-wider text-primary [text-shadow:3px_3px_0_var(--ink)]">SESH</h1>
          <p className="text-sm leading-snug">3 minutos para armar las mejores líneas.</p>
        </div>

        <nav aria-label="Mapa" className="grid grid-cols-2 gap-2">
          {MAPS.map((map) => {
            const active = map.id === activeId;
            return (
              <a
                key={map.id}
                href={`?map=${map.id}`}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "rounded-sm border-4 border-ink px-2 py-2 text-center font-display text-[9px] uppercase leading-relaxed",
                  active ? "bg-secondary" : "bg-card text-muted-foreground",
                )}
              >
                {map.name}
              </a>
            );
          })}
        </nav>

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
