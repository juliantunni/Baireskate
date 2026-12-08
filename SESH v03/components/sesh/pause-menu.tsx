"use client";

import { useState, useSyncExternalStore } from "react";
import { legacy } from "@/lib/legacy/client";
import { session } from "@/lib/skate/session";
import { GamepadSettings } from "./gamepad-ui";
import { HowToPlay } from "./how-to-play";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";

type Clean = "graffiti" | "wear" | "all";

const CLEAN_TEXT: Record<Clean, string> = {
  graffiti: "Se borran todos los graffitis del parque.",
  wear: "Se limpian la mugre y las marcas de ruedas del piso.",
  all: "Se borran los graffitis y se limpia todo el piso.",
};

export function PauseMenu() {
  const [help, setHelp] = useState(false);
  const [pad, setPad] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [confirm, setConfirm] = useState<Clean | null>(null);
  // Online the park is everyone's: you can only take your own graffiti down, and the floor stays as ridden.
  const { shared } = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);

  const clean = (what: Clean) => {
    if (what !== "wear") legacy.clearGraffiti();
    if (what !== "graffiti") legacy.clearWear();
    setConfirm(null);
    setCleaning(false);
  };

  return (
    <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-ink/60 p-4">
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="pause-title" className="flex w-full max-w-xs flex-col gap-4 p-5">
        <PanelTitle id="pause-title" className="text-center">
          {confirm ? "¿Seguro?" : cleaning ? "Limpiar el parque" : "Pausa"}
        </PanelTitle>
        {confirm ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm leading-snug">
              {shared ? "Se borran todos los graffitis que pintaste vos. Los de los demás quedan. No se puede deshacer." : `${CLEAN_TEXT[confirm]} Es para todos los que juegan este parque y no se puede deshacer.`}
            </p>
            <PixelButton autoFocus onClick={() => clean(confirm)}>
              Sí, borrar
            </PixelButton>
            <PixelButton tone="paper" onClick={() => setConfirm(null)}>
              No
            </PixelButton>
          </div>
        ) : cleaning ? (
          <div className="flex flex-col gap-2">
            <PixelButton tone="paper" onClick={() => setConfirm("graffiti")}>
              {shared ? "Mis graffitis" : "Graffitis"}
            </PixelButton>
            {shared ? (
              <p className="text-xs leading-relaxed text-muted-foreground">El piso del parque online es de todos: la mugre y las marcas quedan.</p>
            ) : (
              <>
                <PixelButton tone="paper" onClick={() => setConfirm("wear")}>
                  Mugre y marcas
                </PixelButton>
                <PixelButton tone="paper" onClick={() => setConfirm("all")}>
                  Todo
                </PixelButton>
              </>
            )}
            <PixelButton autoFocus onClick={() => setCleaning(false)}>
              Volver
            </PixelButton>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <PixelButton autoFocus onClick={() => session.resume()}>
              Seguir
            </PixelButton>
            <PixelButton tone="paper" onClick={() => setHelp(true)}>
              Cómo jugar
            </PixelButton>
            <PixelButton tone="paper" onClick={() => setCleaning(true)}>
              {shared ? "Borrar mis graffitis" : "Limpiar el parque"}
            </PixelButton>
            <PixelButton tone="paper" onClick={() => setPad(true)}>
              Joystick
            </PixelButton>
            <PixelButton tone="paper" onClick={() => session.start()}>
              Reiniciar
            </PixelButton>
            <PixelButton tone="paper" onClick={() => session.quit()}>
              Menú
            </PixelButton>
          </div>
        )}
      </GbcPanel>
      {help ? <HowToPlay onClose={() => setHelp(false)} /> : null}
      {pad ? <GamepadSettings onClose={() => setPad(false)} /> : null}
    </div>
  );
}
