"use client";

import dynamic from "next/dynamic";
import { useEffect, useSyncExternalStore } from "react";
import { startMetrics } from "@/lib/metrics";
import { ChatInput, ChatLog } from "./chat-box";
import { ComboDisplay } from "./combo-display";
import { CompPanel } from "./comp-ui";
import { DmWindow } from "./dm-window";
import { DuelPanel } from "./duel-ui";
import { MissionNotice, TaskNotice, NpcDialog, NpcShop, QuestGesture, QuestTracker, QuestGuide, SkaterHint } from "./quest-ui";
import { ClipEditor } from "./clip-ui";
import { PhotoUI } from "./photo-ui";
import { GameCanvas } from "./game-canvas";
import { GestureZone } from "./gesture-zone";
import { LookPanel } from "./look-panel";
import { GamepadBadge, usePadActive } from "./gamepad-ui";
import { GraffitiPanel } from "./graffiti-panel";
import { HudButtons, HudClock, RadialMenu, ClipChoice } from "./hud-top";
import { MoveStick } from "./move-stick";
import { PauseMenu } from "./pause-menu";
import { ShopPanel } from "./shop-ui";
import { shop } from "@/lib/outfit/shop";
import { AchievementNotice } from "./achievements-ui";
import { ChusmearPanel, PlayerMenuPanel } from "./player-menu";
import { CrewPanel, SkaterNewsBubble } from "./crew-ui";
import { GoalsPanel } from "./goals-ui";
import { GlossaryPanels } from "./glossary-ui";
import { GlossaryEditor } from "./glossary-editor";
import { GlossaryShoot } from "./glossary-shoot";
import { GhostPanel, TandaClock } from "./ghost-ui";
import { InviteNotice } from "./invite-ui";
import { ResultsScreen } from "./results-screen";
import { StartScreen } from "./start-screen";
import { CrtOverlay } from "./ui/crt-overlay";
import { useHudStage } from "./hud-stage";
import { PresenceNotice, SeshPanel } from "./presence-ui";
import { useHud } from "./use-hud";
import { homeBots } from "@/lib/skate/home-bots";
import { ParkLoading } from "./park-loading";
import { PodiumGallery } from "./podium-ui";
import { GiftNotice } from "./gift-notice";
import { GraphicsNotice } from "./graphics-notice";
import { WhereAdmin } from "./where-admin";
import { ModeNotice } from "./mode-notice";
import { SeshCountdown, SeshLine, SeshPolaroid, SeshPrize, SeshRanking, SeshTimer } from "./sesh-event";
import { useSeshBusy } from "./use-sesh";
import { WeeklyNotice } from "./weekly-card";
import { useTouch } from "./use-touch";
import { CameraGate, WatchPanel } from "./watch-ui";
import { spectate } from "@/lib/skate/spectate";

const BotRecorder = dynamic(() => import("./bot-recorder").then((m) => m.BotRecorder), { ssr: false });
const BotPreview = dynamic(() => import("./bot-recorder").then((m) => m.BotPreview), { ssr: false });
const noChange = () => () => undefined;

/**
 * Full-screen game: the 3D park underneath, the HUD on top. Coins, who's here
 * and the mission's step top left, buttons top right, the combo line top centre (never over the
 * skater, never pushing the sticks), the two big sticks low and a little in
 * from the edges, and the kick button with the board (feet position) above the
 * right stick.
 */
export function SeshApp({ camera = false }: { camera?: boolean } = {}) {
  const { phase } = useHud();
  const playing = phase === "playing";
  // Graffiti mode has its own panel; the riding HUD steps aside.
  const painting = phase === "graffiti";
  // Photo mode: its own controls over the still park.
  const photoing = phase === "photo";
  const stage = useHudStage();
  // (a SESH: nothing on the screen but its own)
  const event = useSeshBusy();
  // Watching: no skater of your own, so no kick or trick stick (the left stick flies the free camera).
  const watching = phase === "watching";
  // Playing with a joystick: the on-screen sticks and buttons step aside (they come back at a touch).
  const pad = usePadActive();
  // A computer (no touch): the on-screen stick steps aside (WASD and the mouse do it).
  const touch = useTouch();
  const shopOpen = useSyncExternalStore(shop.subscribe, () => shop.get().open, () => false);
  useEffect(startMetrics, []);
  // Internal tool, ?diag&bots (previews and local only).
  const botTool = useSyncExternalStore(noChange, homeBots.tool, () => false);
  const previewing = useSyncExternalStore(homeBots.subscribe, homeBots.previewing, () => false);
  // /camara with the screen clean: nothing over the park but the camera's own way back.
  const clean = useSyncExternalStore(spectate.subscribe, spectate.clean, () => false) && watching;

  return (
    <main className="fixed inset-0 overflow-hidden bg-ink">
      <GameCanvas />

      {camera ? <CameraGate /> : null}
      {clean ? (
        <div className="pointer-events-none absolute inset-0 z-10">
          <WatchPanel />
        </div>
      ) : null}
      <div className={painting || photoing || phase === "intro" || clean ? "hidden" : "pointer-events-none absolute inset-0 z-10"}>
        {/* What's touched to play goes first, under everything else: where a card is over your skater, a tap is the card's. */}
        {/* (with a joystick, for its hints: how to push, the first trick) */}
        {watching ? null : <GestureZone active={playing} />}
        {/* The left stick (kept in its place, invisible, with a joystick). */}
        <div className="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-[max(1rem,7vw)]">
          <div className={pad || !touch ? "invisible" : undefined}>
            <MoveStick active={playing || watching} />
          </div>
        </div>
        {/* (over the gesture zone, under the cards) */}
        {event ? null : <SkaterNewsBubble />}
        <RadialMenu />
        <SkaterHint />

        {/* Moderators: the coordinates and the teleporter, top middle. */}
        <div className="absolute left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] z-20 -translate-x-1/2">
          <WhereAdmin />
        </div>
        <div className="absolute left-3 top-[max(0.75rem,env(safe-area-inset-top))] z-20 flex flex-col items-start gap-2">
          <HudClock />
          {botTool ? <BotRecorder /> : null}
          {event ? null : <QuestTracker />}
          {/* (photo mode shows them itself, over its own controls) */}
          {photoing ? null : (
            <>
              {stage.people ? <ChatLog online /> : null}
              <DmWindow />
            </>
          )}
          <ModeNotice />
          <InviteNotice />
          <GiftNotice />
          <GraphicsNotice />
          <WeeklyNotice />
          <PresenceNotice />
        </div>
        {/* Under the combo's line, centred on the whole screen. */}
        <div className="absolute inset-x-0 top-[calc(max(0.75rem,env(safe-area-inset-top))+6.25rem)] z-20 flex flex-col items-center gap-4">
          <MissionNotice />
          <TaskNotice />
          <AchievementNotice />
        </div>
        {/* (over the gesture zone: on a short screen, a phone on its side, they reach down into it) */}
        <div className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-20">
          <HudButtons />
          <SeshTimer />
        </div>
        <GlossaryShoot />
        <div className="absolute inset-x-24 top-[max(0.75rem,env(safe-area-inset-top))] z-20 flex flex-col items-center gap-3">
          <SeshLine />
          <ComboDisplay />
          <WatchPanel />
          <ClipChoice />
          <DuelPanel />
          <CompPanel />
          <TandaClock />
          <GhostPanel />
          <PlayerMenuPanel />
          <NpcDialog />
          <SeshPanel />
          {photoing ? null : <ChatInput />}
        </div>

        <GoalsPanel />
        <SeshCountdown stick={touch && !pad} />
        <SeshRanking />

        {/* (with a joystick too: the same moves, as a reference) */}
        {watching || event ? null : <QuestGesture />}
      </div>

      {phase === "intro" ? (
        previewing ? <BotPreview /> : <StartScreen />
      ) : (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <ParkLoading />
        </div>
      )}
      {phase === "paused" && !shopOpen ? <PauseMenu /> : null}
      <ShopPanel />
      <LookPanel />
      {painting ? <GraffitiPanel /> : null}
      {phase === "over" ? <ResultsScreen /> : null}
      <ChusmearPanel />
      <CrewPanel />
      <ClipEditor />
      {photoing ? <PhotoUI /> : null}
      {painting || photoing || event ? null : <QuestGuide />}
      <NpcShop />
      <PodiumGallery />
      <SeshPolaroid />
      <SeshPrize />
      <GlossaryPanels />
      {phase === "paused" ? <GlossaryEditor /> : null}
      <GamepadBadge />
      <CrtOverlay />
    </main>
  );
}
