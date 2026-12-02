"use client";

import { useState } from "react";
import { controls } from "@/lib/skate/input";
import { session } from "@/lib/skate/session";
import { HowToPlay } from "./how-to-play";
import { GbcPanel, PixelButton } from "./ui/pixel";

/** Title card: Skate, and How to play. Everything else lives in the how-to slides. */
export function StartScreen() {
  const [help, setHelp] = useState(false);

  return (
    <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-ink/55 p-4">
      <GbcPanel className="flex w-full max-w-xs flex-col gap-5 p-5">
        <div className="flex flex-col items-center gap-2 text-center">
          <h1 className="font-display text-3xl leading-none tracking-wider text-primary [text-shadow:3px_3px_0_var(--ink)]">SESH</h1>
          <p className="text-sm leading-snug">Villa Luro. 3 minutos para armar las mejores líneas.</p>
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
