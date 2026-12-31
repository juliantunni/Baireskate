"use client";

import { useL } from "@/lib/use-lang";
import { useState, useSyncExternalStore } from "react";
import { addressToCopy } from "@/lib/invited";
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
  const L = useL();
  return (
    <div role="status" className={cn("flex flex-col items-center gap-3 text-center", className)}>
      <Wheel className="size-14" />
      <p className="hud-ink font-display text-base uppercase leading-none text-white">{children}</p>
      <p className="wait-long hud-ink text-sm leading-tight text-white">{L("La primera vez tarda un poco más.", "The first time takes a little longer.")}</p>
    </div>
  );
}

/** Opened inside an app (Instagram, WhatsApp, Facebook, TikTok…): its own browser, often without WebGL. */
export function inApp(): boolean {
  return typeof navigator !== "undefined" && /Instagram|FBAN|FBAV|FB_IAB|WhatsApp|TikTok|musical_ly|BytedanceWebview|Twitter|Telegram|; wv\)/i.test(navigator.userAgent);
}

/** Copies the game's address (with the invitation or the ghost you came with), to open it in a real browser. */
export function CopyLink() {
  const L = useL();
  const [done, setDone] = useState(false);
  const copy = async () => {
    const url = addressToCopy();
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const area = document.createElement("textarea");
      area.value = url;
      area.style.cssText = "position:fixed;opacity:0";
      document.body.append(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      if (!ok) return void window.prompt(L("Copiá el link:", "Copy the link:"), url);
    }
    setDone(true);
  };
  return <PixelButton onClick={() => void copy()}>{done ? L("¡Link copiado!", "Link copied!") : L("Copiar link", "Copy link")}</PixelButton>;
}

/** Until the park is drawn: that it's coming, or why it isn't. */
export function ParkLoading({ className }: { className?: string }) {
  const L = useL();
  const ready = useSyncExternalStore(menuView.subscribe, menuView.ready, () => false);
  const failed = useSyncExternalStore(menuView.subscribe, menuView.failed, () => null);
  // (its place is kept, so nothing moves when it goes)
  if (ready) return <div aria-hidden="true" className={cn("pointer-events-none", className)} />;
  if (!failed) return <Loading className={className}>{L("Cargando el park…", "Loading the park…")}</Loading>;
  return (
    <div role="alert" className={cn("pointer-events-auto flex flex-col items-center gap-3 text-center", className)}>
      <p className="max-w-80 rounded-lg border-2 border-ink bg-card px-3 py-2 text-sm leading-snug text-card-foreground">
        {failed === "webgl"
          ? inApp()
            ? L("Este navegador (el de la app) no puede abrir los gráficos 3D. Copiá el link y abrilo en Chrome o Safari.", "This browser (the app's) can't run 3D graphics. Copy the link and open it in Chrome or Safari.")
            : L("Tu navegador no pudo abrir los gráficos 3D. Abrilo en Chrome o activá la aceleración por hardware en la configuración del navegador.", "Your browser couldn't run 3D graphics. Open it in Chrome or turn on hardware acceleration in the browser settings.")
          : L("No se pudo cargar el park. Fijate la conexión y probá de nuevo.", "Couldn't load the park. Check your connection and try again.")}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        {failed === "webgl" ? <CopyLink /> : null}
        <PixelButton onClick={() => window.location.reload()}>{L("Recargar", "Reload")}</PixelButton>
      </div>
    </div>
  );
}
