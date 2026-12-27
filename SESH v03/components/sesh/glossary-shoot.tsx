"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Camera } from "@phosphor-icons/react";
import { glossaryEditor } from "@/lib/glossary/editor";
import { by } from "@/lib/skate/device-words";
import { session } from "@/lib/skate/session";
import { DeviceText } from "./device-text";
import { secondFinger } from "./second-finger";
import { CloseButton } from "./ui/close-button";
import { useHud } from "./use-hud";

const HOW = by("Patiná y tocá para congelar", "Patiná y apretá F para congelar", "Patiná y apretá L3 para congelar");

/**
 * Riding on the way to a dictionary picture: you do the trick, or go where it's to be taken, and this freezes
 * the park as it is that moment, to frame it. The cross goes back to the word.
 */
export function GlossaryShoot() {
  const { shooting, draft } = useSyncExternalStore(glossaryEditor.subscribe, glossaryEditor.get, glossaryEditor.get);
  const { phase } = useHud();
  const on = shooting && phase === "playing";
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "KeyF" || e.repeat || e.ctrlKey || e.metaKey || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      e.preventDefault();
      session.photo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on]);
  if (!on) return null;
  return (
    // (under the HUD's buttons, by the right thumb; lying down, beside them)
    <div {...secondFinger} className="absolute right-3 top-[calc(max(0.75rem,env(safe-area-inset-top))+9rem)] z-20 flex flex-col items-end gap-2 short:right-20 short:top-[max(0.75rem,env(safe-area-inset-top))]">
      <button type="button" onClick={() => session.photo()} aria-label="Congelar y encuadrar" className="pointer-events-auto flex size-[72px] items-center justify-center rounded-full border-[4px] border-ink bg-accent text-ink shadow-[3px_3px_0_0_var(--ink)] active:scale-95">
        <Camera className="size-9" weight="bold" aria-hidden="true" />
      </button>
      <div className="pointer-events-auto flex max-w-[11.5rem] items-center gap-2 rounded-lg border-[3px] border-ink bg-[#f6f4ea] py-1.5 pl-2 pr-1.5 text-ink">
        <p className="min-w-0 text-xs leading-tight">
          <span className="block truncate font-display text-[11px] uppercase">Foto: {draft?.entry.name || "palabra nueva"}</span>
          <DeviceText>{HOW}</DeviceText>
        </p>
        <CloseButton onClick={() => session.pause()} label="Volver al diccionario" className="size-7" />
      </div>
    </div>
  );
}
