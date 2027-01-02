"use client";

import { useEffect, useSyncExternalStore } from "react";
import { account } from "@/lib/account";
import { shop } from "@/lib/outfit/shop";
import { menuView } from "@/lib/skate/menu-view";
import { session } from "@/lib/skate/session";
import { ClipEditor } from "./clip-ui";
import { ComboDisplay } from "./combo-display";
import { GameCanvas } from "./game-canvas";
import { GamepadBadge, usePadActive } from "./gamepad-ui";
import { GestureZone } from "./gesture-zone";
import { GraffitiPanel } from "./graffiti-panel";
import { GraphicsNotice } from "./graphics-notice";
import { ClipChoice, HudButtons, RadialMenu } from "./hud-top";
import { LookPanel } from "./look-panel";
import { ModeNotice } from "./mode-notice";
import { MoveStick } from "./move-stick";
import { ParkLoading } from "./park-loading";
import { PauseMenu } from "./pause-menu";
import { PhotoUI } from "./photo-ui";
import { ShopPanel } from "./shop-ui";
import { CrtOverlay } from "./ui/crt-overlay";
import { useHud } from "./use-hud";
import { useTouch } from "./use-touch";

/**
 * The game on a level from /admin (lib/skate/level.ts): SeshApp (sesh-app.tsx) with what there is to do on your own, and straight
 * into the park, with no start screen.
 */
export function LevelApp() {
  const { phase } = useHud();
  const playing = phase === "playing";
  const painting = phase === "graffiti";
  const photoing = phase === "photo";
  const ready = useSyncExternalStore(menuView.subscribe, menuView.ready, () => false);
  const shopOpen = useSyncExternalStore(shop.subscribe, () => shop.get().open, () => false);
  const pad = usePadActive();
  const touch = useTouch();
  useEffect(() => {
    void account.load();
    session.start();
  }, []);

  return (
    <main className="fixed inset-0 overflow-hidden bg-ink">
      <GameCanvas />
      <div className={painting || photoing || !ready ? "hidden" : "pointer-events-none absolute inset-0 z-10"}>
        <GestureZone active={playing} />
        <div className="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-[max(1rem,7vw)]">
          <div className={pad || !touch ? "invisible" : undefined}>
            <MoveStick active={playing} />
          </div>
        </div>
        <RadialMenu />
        <div className="absolute left-3 top-[max(0.75rem,env(safe-area-inset-top))] z-20 flex flex-col items-start gap-2">
          <ModeNotice />
          <GraphicsNotice />
        </div>
        <div className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-20">
          <HudButtons />
        </div>
        <div className="absolute inset-x-24 top-[max(0.75rem,env(safe-area-inset-top))] z-20 flex flex-col items-center gap-3">
          <ComboDisplay />
          <ClipChoice />
        </div>
      </div>
      {ready ? null : (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <ParkLoading />
        </div>
      )}
      {phase === "paused" && !shopOpen && ready ? <PauseMenu /> : null}
      <ShopPanel />
      <LookPanel />
      {painting ? <GraffitiPanel /> : null}
      <ClipEditor />
      {photoing ? <PhotoUI /> : null}
      <GamepadBadge />
      <CrtOverlay />
    </main>
  );
}
