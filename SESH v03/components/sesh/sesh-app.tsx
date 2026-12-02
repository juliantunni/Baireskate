"use client";

import { useState } from "react";
import { ComboDisplay } from "./combo-display";
import { FlickStick } from "./flick-stick";
import { GameCanvas } from "./game-canvas";
import { HudButtons, HudClock } from "./hud-top";
import { KickButton } from "./kick-button";
import { MoveStick } from "./move-stick";
import { PauseMenu } from "./pause-menu";
import { PhysicsPanel } from "./physics-panel";
import { ResultsScreen } from "./results-screen";
import { StanceButton } from "./stance-button";
import { StartScreen } from "./start-screen";
import { CrtOverlay } from "./ui/crt-overlay";
import { useHud } from "./use-hud";

/**
 * Full-screen game: the 3D park underneath, the HUD on top. Clock and score
 * top left, buttons top right, the combo line top centre (never over the
 * skater, never pushing the sticks), the two big sticks low and a little in
 * from the edges, and the kick button with the board (feet position) above the
 * right stick.
 */
export function SeshApp() {
  const { phase } = useHud();
  const playing = phase === "playing";
  const [physics, setPhysics] = useState(false);

  return (
    <main className="fixed inset-0 overflow-hidden bg-ink">
      <GameCanvas />

      <div className="pointer-events-none absolute inset-0 z-10">
        <div className="absolute left-3 top-[max(0.75rem,env(safe-area-inset-top))]">
          <HudClock />
        </div>
        <div className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))]">
          <HudButtons physicsOpen={physics} onPhysics={() => setPhysics((open) => !open)} />
        </div>
        <div className="absolute inset-x-24 top-[max(0.75rem,env(safe-area-inset-top))] flex justify-center">
          <ComboDisplay />
        </div>

        <div className="absolute inset-x-0 bottom-[max(1.25rem,env(safe-area-inset-bottom))] flex items-end justify-between px-[max(1rem,7vw)]">
          <MoveStick active={playing} />
          <div className="relative">
            <div className="absolute bottom-full right-full mb-1 mr-[-1.5rem] flex items-end gap-3">
              <KickButton active={playing} />
              <StanceButton active={playing} />
            </div>
            <FlickStick active={playing} />
          </div>
        </div>
      </div>

      {physics ? <PhysicsPanel onClose={() => setPhysics(false)} /> : null}
      {phase === "intro" ? <StartScreen /> : null}
      {phase === "paused" ? <PauseMenu /> : null}
      {phase === "over" ? <ResultsScreen /> : null}
      <CrtOverlay />
    </main>
  );
}
