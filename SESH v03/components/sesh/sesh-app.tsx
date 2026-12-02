"use client";

import { ComboDisplay } from "./combo-display";
import { FlickStick } from "./flick-stick";
import { GameCanvas } from "./game-canvas";
import { HudTop } from "./hud-top";
import { KickButton } from "./kick-button";
import { MoveStick } from "./move-stick";
import { PauseMenu } from "./pause-menu";
import { ResultsScreen } from "./results-screen";
import { StanceButton } from "./stance-button";
import { StartScreen } from "./start-screen";
import { CrtOverlay } from "./ui/crt-overlay";
import { useHud } from "./use-hud";

/** Full-screen game: Pixi plaza underneath, GBC HUD and the two sticks on top. */
export function SeshApp() {
  const { phase } = useHud();
  const playing = phase === "playing";

  return (
    <main className="fixed inset-0 overflow-hidden bg-ink">
      <GameCanvas />

      <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between">
        <div className="flex flex-col">
          <HudTop />
          <ComboDisplay />
        </div>

        <div className="flex flex-col gap-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="flex items-end justify-between px-5">
            <div className="flex flex-col items-center gap-3">
              <KickButton active={playing} />
              <MoveStick active={playing} />
            </div>
            <div className="flex flex-col items-center gap-3">
              <StanceButton active={playing} />
              <FlickStick active={playing} />
            </div>
          </div>
        </div>
      </div>

      {phase === "intro" ? <StartScreen /> : null}
      {phase === "paused" ? <PauseMenu /> : null}
      {phase === "over" ? <ResultsScreen /> : null}
      <CrtOverlay />
    </main>
  );
}
