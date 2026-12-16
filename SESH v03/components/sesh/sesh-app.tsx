"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { startMetrics } from "@/lib/metrics";
import { ChatInput, ChatLog, OnlineBar } from "./chat-box";
import { ComboDisplay } from "./combo-display";
import { CompPanel, NitroButton } from "./comp-ui";
import { DmWindow } from "./dm-window";
import { DuelPanel } from "./duel-ui";
import { MissionNotice, TaskNotice, NpcDialog, NpcShop, QuestGesture, QuestTracker, QuestGuide, SkaterHint } from "./quest-ui";
import { ClipEditor } from "./clip-ui";
import { PhotoUI } from "./photo-ui";
import { GameCanvas } from "./game-canvas";
import { GestureZone } from "./gesture-zone";
import { GamepadBadge, usePadActive } from "./gamepad-ui";
import { GraffitiPanel } from "./graffiti-panel";
import { HudButtons, HudClock, RadialMenu } from "./hud-top";
import { MoveStick } from "./move-stick";
import { Speedometer } from "./speedometer";
import { PauseMenu } from "./pause-menu";
import { ShopPanel } from "./shop-ui";
import { shop } from "@/lib/outfit/shop";
import { AchievementNotice } from "./achievements-ui";
import { ChusmearPanel, PlayerMenuPanel } from "./player-menu";
import { ResultsScreen } from "./results-screen";
import { StartScreen } from "./start-screen";
import { CrtOverlay } from "./ui/crt-overlay";
import { useHud } from "./use-hud";
import { WatchPanel } from "./watch-ui";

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
  // Photo mode: its own controls over the still park.
  const photoing = phase === "photo";
  // Watching: no skater of your own, so no kick or trick stick (the left stick flies the free camera).
  const watching = phase === "watching";
  // Playing with a joystick: the on-screen sticks and buttons step aside (they come back at a touch).
  const pad = usePadActive();
  // On a phone the stick is all there is down there (no speedometer: room for the thumb).
  const [touch] = useState(() => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches);
  const shopOpen = useSyncExternalStore(shop.subscribe, () => shop.get().open, () => false);
  useEffect(startMetrics, []);

  return (
    <main className="fixed inset-0 overflow-hidden bg-ink">
      <GameCanvas />

      <div className={painting || photoing ? "hidden" : "pointer-events-none absolute inset-0 z-10"}>
        <div className="absolute left-3 top-[max(0.75rem,env(safe-area-inset-top))] flex flex-col items-start gap-2">
          <HudClock />
          <OnlineBar />
          <QuestTracker />
          <ChatLog />
          <DmWindow />
        </div>
        {/* Under the combo's line, centred on the whole screen. */}
        <div className="absolute inset-x-0 top-[calc(max(0.75rem,env(safe-area-inset-top))+5.5rem)] z-20 flex flex-col items-center gap-4">
          <MissionNotice />
          <TaskNotice />
          <AchievementNotice />
        </div>
        <div className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))]">
          <HudButtons />
        </div>
        <div className="absolute inset-x-24 top-[max(0.75rem,env(safe-area-inset-top))] z-20 flex flex-col items-center gap-3">
          <ComboDisplay />
          <WatchPanel />
          <DuelPanel />
          <CompPanel />
          <PlayerMenuPanel />
          <NpcDialog />
          <ChatInput />
        </div>

        {/* (with a joystick too: the same moves, as a reference) */}
        {watching ? null : <QuestGesture />}
        {pad || watching ? null : <GestureZone active={playing} />}
        <div className="absolute bottom-[42%] right-3">
          <NitroButton />
        </div>
        {/* The speedometer arcs over the left stick (with a joystick, or a mouse); on a phone, the stick alone. */}
        <div className="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-[max(1rem,7vw)]">
          {playing && (pad || !touch) ? <Speedometer /> : null}
          <div className={pad ? "invisible" : undefined}>
            <MoveStick active={playing || watching} />
          </div>
        </div>
      </div>

      {phase === "intro" ? <StartScreen /> : null}
      {phase === "paused" && !shopOpen ? <PauseMenu /> : null}
      <ShopPanel />
      {painting ? <GraffitiPanel /> : null}
      {phase === "over" ? <ResultsScreen /> : null}
      <ChusmearPanel />
      <RadialMenu />
      <ClipEditor />
      {photoing ? <PhotoUI /> : null}
      <SkaterHint />
      {painting || photoing ? null : <QuestGuide />}
      <NpcShop />
      <GamepadBadge />
      <CrtOverlay />
    </main>
  );
}
