"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Eye, Move } from "lucide-react";
import { L } from "@/lib/i18n";
import { useL } from "@/lib/use-lang";
import { cn } from "@/lib/utils";
import { useTouch } from "./use-touch";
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
  if (spectate.operator) return <CameraPanel view={view} />;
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

const DRONE_HELP = L(
  by("movete con el stick, mirá arrastrando y subí o bajá con las flechas", "WASD para moverte, arrastrá para mirar, E y Q para subir y bajar, R y F para inclinar, Shift para ir rápido", "stick izquierdo para moverte, derecho para girar, y subí o bajá con las flechas de la pantalla"),
  by("move with the stick, drag to look and go up or down with the arrows", "WASD to move, drag to look, E and Q to go up and down, R and F to tilt, Shift to go fast", "left stick to move, right stick to turn, and the on-screen arrows to go up or down"),
);
const KEYS = { drone: "1", fixed: "2", turn: "3", follow: "4", filmer: "5" } as const;

/** /camara (moderators, to film a SESH): drone, fixed, the rider on turn, or following someone; and the screen clean. */
function CameraPanel({ view }: { view: SpectateView }) {
  const clean = useSyncExternalStore(spectate.subscribe, spectate.clean, () => false);
  const locked = useSyncExternalStore(spectate.subscribe, spectate.lockedView, () => true);
  const side = useSyncExternalStore(spectate.subscribe, spectate.side, () => 1 as const);
  const low = useSyncExternalStore(spectate.subscribe, spectate.low, () => false);
  const touch = useTouch();
  const modes: { id: keyof typeof KEYS; label: string; go: () => void }[] = [
    { id: "drone", label: "Drone", go: () => spectate.drone() },
    { id: "fixed", label: L("Fija", "Fixed"), go: () => spectate.fixed() },
    { id: "turn", label: L("Turno", "Turn"), go: () => spectate.turn() },
    { id: "follow", label: L("Seguir", "Follow"), go: () => spectate.follow() },
    { id: "filmer", label: "Filmer", go: () => spectate.filmer() },
  ];
  const hold = (lift: number) => ({
    onPointerDown: () => (spectate.lift = lift),
    onPointerUp: () => (spectate.lift = 0),
    onPointerCancel: () => (spectate.lift = 0),
    onPointerLeave: () => (spectate.lift = 0),
  });
  if (clean)
    return touch ? (
      <button type="button" onClick={() => spectate.toggleClean()} aria-label={L("Mostrar los controles", "Show the controls")} className="pointer-events-auto fixed bottom-3 right-3 size-8 rounded-full border-2 border-white/30 opacity-30" />
    ) : null;
  return (
    <>
      <GbcPanel className="pointer-events-auto flex w-[min(26rem,92vw)] flex-col items-center gap-2 p-2.5 text-center" role="region" aria-label={L("Cámara", "Camera")}>
        <p className="font-display text-[12px] uppercase leading-none text-muted-foreground">{L("Cámara", "Camera")}</p>
        <div className="grid w-full grid-cols-5 gap-1.5">
          {modes.map((m) => (
            <PixelButton key={m.id} tone={view.mode === m.id ? undefined : "paper"} className="px-1 py-1.5 text-[13px]" onClick={m.go} aria-pressed={view.mode === m.id}>
              {m.label}
              {touch ? null : <span className="ml-1 opacity-60">{KEYS[m.id]}</span>}
            </PixelButton>
          ))}
        </div>
        <p className="text-sm leading-snug" aria-live="polite">
          {view.mode === "drone" ? <DeviceText>{DRONE_HELP}</DeviceText> : null}
          {view.mode === "fixed" ? L("La cámara queda quieta donde está. Para moverla, volvé al drone y elegí Fija de nuevo.", "The camera stays where it is. To move it, go back to the drone and pick Fixed again.") : null}
          {view.mode === "turn" ? (view.name ? <>{L("Turno de", "On turn:")} <strong>{view.name}</strong></> : L("Esperando el próximo turno de la sesh.", "Waiting for the sesh's next turn.")) : null}
          {view.mode === "filmer" ? (view.target ? <>{L("Filmando a", "Filming")} <strong>{view.name}</strong>{L(" (en la sesh, el de turno)", " (in a sesh, whoever's on turn)")}</> : L("No hay nadie patinando ahora.", "Nobody is skating now.")) : null}
          {view.mode === "follow" || view.mode === "free" ? (view.target ? <>{L("Siguiendo a", "Following")} <strong>{view.name}</strong> · <DeviceText>{L(by("cambiá con las flechas", "Tab para el siguiente", "cambiá con las flechas"), by("switch with the arrows", "Tab for the next one", "switch with the arrows"))}</DeviceText></> : L("No hay nadie patinando ahora.", "Nobody is skating now.")) : null}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {(view.mode === "follow" || view.mode === "filmer") && spectate.count > 1 ? (
            <>
              <button type="button" className={ARROW} onClick={() => spectate.cycle(-1)} aria-label={L("Jugador anterior", "Previous player")}>
                <ChevronLeft className="size-5" aria-hidden="true" />
              </button>
              <button type="button" className={ARROW} onClick={() => spectate.cycle(1)} aria-label={L("Jugador siguiente", "Next player")}>
                <ChevronRight className="size-5" aria-hidden="true" />
              </button>
            </>
          ) : null}
          {view.mode === "filmer" ? (
            <>
              <PixelButton tone="paper" className="px-3 py-2" onClick={() => spectate.switchSide()}>
                {side === 1 ? L("Lado derecho", "Right side") : L("Lado izquierdo", "Left side")}
                {touch ? null : <span className="ml-1 opacity-60">X</span>}
              </PixelButton>
              <PixelButton tone="paper" className="px-3 py-2" onClick={() => spectate.toggleLow()} aria-pressed={low}>
                {low ? L("Al ras del piso", "Low on the floor") : L("Altura normal", "Normal height")}
                {touch ? null : <span className="ml-1 opacity-60">G</span>}
              </PixelButton>
            </>
          ) : null}
          {view.mode === "follow" || view.mode === "turn" ? (
            <PixelButton tone="paper" className="px-3 py-2" onClick={() => spectate.toggleLock()} aria-pressed={locked}>
              {locked ? L("Vista del jugador", "Player's view") : L("Vista libre", "Free view")}
              {touch ? null : <span className="ml-1 opacity-60">L</span>}
            </PixelButton>
          ) : null}
          <PixelButton tone="paper" className="px-3 py-2" onClick={() => spectate.toggleClean()}>
            {L("Pantalla limpia", "Clean screen")}
            {touch ? null : <span className="ml-1 opacity-60">H</span>}
          </PixelButton>
          <PixelButton tone="paper" className="px-3 py-2" onClick={() => session.quit()}>
            {L("Salir", "Exit")}
          </PixelButton>
        </div>
      </GbcPanel>
      {view.mode === "drone" && touch ? (
        <div className="pointer-events-auto fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-[max(1rem,7vw)] flex flex-col gap-2">
          <button type="button" className={cn(ARROW, "size-14 touch-none")} aria-label={L("Subir", "Up")} {...hold(1)}>
            <ChevronUp className="size-8" aria-hidden="true" />
          </button>
          <button type="button" className={cn(ARROW, "size-14 touch-none")} aria-label={L("Bajar", "Down")} {...hold(-1)}>
            <ChevronDown className="size-8" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </>
  );
}

/**
 * /camara's way in: only for moderators (signed in at /admin in this browser). It turns on the camera's
 * modes and goes into the park watching, never skating: it doesn't count for the SESH nor shows in the park.
 */
export function CameraGate() {
  const L = useL();
  const { phase } = useHud();
  const [admin, setAdmin] = useState<boolean | null>(null);
  useEffect(() => {
    spectate.operator = true;
    let live = true;
    fetch("/api/admin", { cache: "no-store" })
      .then((r) => r.json() as Promise<{ admin?: boolean }>)
      .then((r) => live && setAdmin(r.admin === true))
      .catch(() => live && setAdmin(false));
    return () => {
      live = false;
      spectate.operator = false;
    };
  }, []);
  if (phase !== "intro" && phase !== "over") return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/80 p-4">
      <GbcPanel className="flex w-[min(24rem,92vw)] flex-col items-center gap-3 p-4 text-center">
        <p className="font-display text-base uppercase leading-none">{L("Cámara de la sesh", "Sesh camera")}</p>
        {admin === null ? <p className="text-sm">{L("Un momento…", "One moment…")}</p> : null}
        {admin === false ? (
          <p className="text-sm leading-snug">
            {L("Es solo para moderadores. Entrá primero en", "Moderators only. Sign in first at")}{" "}
            <a className="underline" href="/admin">
              /admin
            </a>{" "}
            {L("en este navegador y volvé.", "in this browser and come back.")}
          </p>
        ) : null}
        {admin ? (
          <>
            <p className="text-sm leading-snug">{L("No patinás ni aparecés en el park. Cada ventana es una cámara.", "You don't skate nor show in the park. Each window is a camera.")}</p>
            <PixelButton className="w-full py-2.5" onClick={() => session.watch()}>
              {L("Entrar con la cámara", "Go in with the camera")}
            </PixelButton>
          </>
        ) : null}
      </GbcPanel>
    </div>
  );
}
