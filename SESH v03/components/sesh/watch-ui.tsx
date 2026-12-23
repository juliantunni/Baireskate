"use client";

import { useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight, Eye, Move } from "lucide-react";
import { session } from "@/lib/skate/session";
import { spectate, type SpectateView } from "@/lib/skate/spectate";
import { DeviceText } from "./device-text";
import { by } from "@/lib/skate/device-words";
import { GbcPanel, PixelButton } from "./ui/pixel";
import { useHud } from "./use-hud";

const FREE_CAMERA = by("movete con el stick y girá arrastrando", "movete con WASD y girá arrastrando (o con Q y E)", "movete con el stick izquierdo y girá con el derecho");

const START: SpectateView = { mode: "follow", target: null, name: "" };

const ARROW =
  "tap-area pointer-events-auto flex size-8 shrink-0 items-center justify-center rounded-lg border-[3px] border-ink bg-card text-card-foreground shadow-[2px_2px_0_0_var(--ink)] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none disabled:opacity-40 focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim";

/**
 * Watching instead of skating: who you follow (and the arrows to change), the
 * free camera, and the way back (skate, or the menu).
 */
export function WatchPanel() {
  const { phase } = useHud();
  const view = useSyncExternalStore(spectate.subscribe, spectate.get, () => START);
  if (phase !== "watching") return null;
  const following = view.mode === "follow";
  const nobody = following && !view.target;
  return (
    <GbcPanel className="pointer-events-auto flex w-[min(24rem,88vw)] flex-col items-center gap-2 p-2.5 text-center" role="region" aria-label="Modo espectador">
      <p className="font-display text-[12px] uppercase leading-none text-muted-foreground">Espectador</p>
      {following && !nobody ? (
        <div className="flex w-full items-center gap-2">
          <button type="button" className={ARROW} onClick={() => spectate.cycle(-1)} disabled={spectate.count < 2} aria-label="Jugador anterior">
            <ChevronLeft className="size-5" aria-hidden="true" />
          </button>
          <p className="min-w-0 flex-1 truncate text-base leading-tight" aria-live="polite">
            Mirando a <strong>{view.name}</strong>
          </p>
          <button type="button" className={ARROW} onClick={() => spectate.cycle(1)} disabled={spectate.count < 2} aria-label="Jugador siguiente">
            <ChevronRight className="size-5" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <p className="text-sm leading-snug">
          {nobody ? "No hay nadie patinando ahora. " : null}
          Cámara libre: <DeviceText>{FREE_CAMERA}</DeviceText>.
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        {following ? (
          <PixelButton tone="paper" className="px-3 py-2" onClick={() => spectate.free()}>
            <Move className="size-4" aria-hidden="true" />
            Cámara libre
          </PixelButton>
        ) : (
          <PixelButton tone="paper" className="px-3 py-2" onClick={() => spectate.follow()}>
            <Eye className="size-4" aria-hidden="true" />
            Seguir a alguien
          </PixelButton>
        )}
        <PixelButton className="px-3 py-2" onClick={() => session.start()}>
          Patinar
        </PixelButton>
        <PixelButton tone="paper" className="px-3 py-2" onClick={() => session.quit()}>
          Salir
        </PixelButton>
      </div>
    </GbcPanel>
  );
}
