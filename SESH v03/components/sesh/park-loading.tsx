"use client";

import { useSyncExternalStore } from "react";
import { menuView } from "@/lib/skate/menu-view";
import { cn } from "@/lib/utils";
import { PixelButton } from "./ui/pixel";

/** A skate wheel, rolling while something's on its way. */
export function Wheel({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={cn("wheel-spin shrink-0", className)} aria-hidden="true">
      <circle cx="24" cy="24" r="20.5" fill="#f8f0d0" stroke="var(--ink)" strokeWidth="5" />
      {/* (the print on it, so the turning shows) */}
      <path d="M24 9.5 A14.5 14.5 0 0 1 38.5 24" fill="none" stroke="#e87818" strokeWidth="6" />
      <path d="M24 38.5 A14.5 14.5 0 0 1 9.5 24" fill="none" stroke="#e87818" strokeWidth="6" />
      <circle cx="24" cy="24" r="6.5" fill="#a8b0c8" stroke="var(--ink)" strokeWidth="4" />
    </svg>
  );
}

/** The wheel and what's being waited for. */
export function Loading({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div role="status" className={cn("flex flex-col items-center gap-3 text-center", className)}>
      <Wheel className="size-14" />
      <p className="hud-ink font-display text-base uppercase leading-none text-white">{children}</p>
      <p className="wait-long hud-ink text-sm leading-tight text-white">La primera vez tarda un poco más.</p>
    </div>
  );
}

/** Until the park is drawn: that it's coming, or why it isn't. */
export function ParkLoading({ className }: { className?: string }) {
  const ready = useSyncExternalStore(menuView.subscribe, menuView.ready, () => false);
  const failed = useSyncExternalStore(menuView.subscribe, menuView.failed, () => null);
  // (its place is kept, so nothing moves when it goes)
  if (ready) return <div aria-hidden="true" className={cn("pointer-events-none", className)} />;
  if (!failed) return <Loading className={className}>Cargando el park…</Loading>;
  return (
    <div role="alert" className={cn("pointer-events-auto flex flex-col items-center gap-3 text-center", className)}>
      <p className="rounded-lg border-2 border-ink bg-card px-3 py-2 text-sm leading-snug text-card-foreground">
        {failed === "webgl" ? "Tu navegador no pudo abrir los gráficos 3D. Probá con otro navegador o reiniciá este." : "No se pudo cargar el park. Fijate la conexión y probá de nuevo."}
      </p>
      <PixelButton onClick={() => window.location.reload()}>Recargar</PixelButton>
    </div>
  );
}
