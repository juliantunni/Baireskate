"use client";

import { ChatInput, ChatLog, OnlineBar } from "./chat-box";
import { ComboDisplay } from "./combo-display";
import { CompPanel } from "./comp-ui";
import { DuelPanel } from "./duel-ui";
import { NpcDialog, QuestTracker } from "./quest-ui";
import { FlickStick } from "./flick-stick";
import { GameCanvas } from "./game-canvas";
import { GamepadBadge, usePadActive } from "./gamepad-ui";
import { GraffitiPanel } from "./graffiti-panel";
import { HudButtons, HudClock } from "./hud-top";
import { KickButton } from "./kick-button";
import { MoveStick } from "./move-stick";
import { PauseMenu } from "./pause-menu";
import { ResultsScreen } from "./results-screen";
import { StanceButton } from "./stance-button";
import { StartScreen } from "./start-screen";
import { CrtOverlay } from "./ui/crt-overlay";
import { useHud } from "./use-hud";
import { WatchPanel } from "./watch-ui";
import { WhereReadout } from "./where-readout";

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
  // Graffiti mode has its own panel; the riding HUD steps aside.
  const painting = phase === "graffiti";
  // Watching: no skater of your own, so no kick or trick stick (the left stick flies the free camera).
  const watching = phase === "watching";
  // Playing with a joystick: the on-screen sticks and buttons step aside (they come back at a touch).
  const pad = usePadActive();

  return (
    <main className="fixed inset-0 overflow-hidden bg-ink">
      <GameCanvas />

      <div className={painting ? "hidden" : "pointer-events-none absolute inset-0 z-10"}>
        <div className="absolute left-3 top-[max(0.75rem,env(safe-area-inset-top))] flex flex-col items-start gap-2">
          <HudClock />
          <WhereReadout />
          <OnlineBar />
          <QuestTracker />
          <ChatLog />
        </div>
        <div className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))]">
          <HudButtons />
        </div>
        <div className="absolute inset-x-24 top-[max(0.75rem,env(safe-area-inset-top))] flex flex-col items-center gap-3">
          <ComboDisplay />
          <WatchPanel />
          <DuelPanel />
          <CompPanel />
          <NpcDialog />
          <ChatInput />
        </div>

        <div className={pad ? "hidden" : "absolute inset-x-0 bottom-[max(1.25rem,env(safe-area-inset-bottom))] flex items-end justify-between px-[max(1rem,7vw)]"}>
          <MoveStick active={playing || watching} />
          <div className={watching ? "invisible" : "relative"}>
            <div className="absolute bottom-full right-[4.25rem] mb-3 flex items-end gap-3">
              <KickButton active={playing} />
              <StanceButton active={playing} />
            </div>
            <FlickStick active={playing} />
          </div>
        </div>
      </div>

      {phase === "intro" ? <StartScreen /> : null}
      {phase === "paused" ? <PauseMenu /> : null}
      {painting ? <GraffitiPanel /> : null}
      {phase === "over" ? <ResultsScreen /> : null}
      <GamepadBadge />
      <CrtOverlay />
    </main>
  );
}
