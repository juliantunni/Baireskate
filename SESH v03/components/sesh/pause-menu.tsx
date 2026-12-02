"use client";

import { useState } from "react";
import { session } from "@/lib/skate/session";
import { HowToPlay } from "./how-to-play";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";

export function PauseMenu() {
  const [help, setHelp] = useState(false);

  return (
    <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-ink/60 p-4">
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="pause-title" className="flex w-full max-w-xs flex-col gap-4 p-5">
        <PanelTitle id="pause-title" className="text-center">
          Pausa
        </PanelTitle>
        <div className="flex flex-col gap-2">
          <PixelButton autoFocus onClick={() => session.resume()}>
            Seguir
          </PixelButton>
          <PixelButton tone="paper" onClick={() => setHelp(true)}>
            Cómo jugar
          </PixelButton>
          <PixelButton tone="paper" onClick={() => session.start()}>
            Reiniciar
          </PixelButton>
          <PixelButton tone="paper" onClick={() => session.quit()}>
            Menú
          </PixelButton>
        </div>
      </GbcPanel>
      {help ? <HowToPlay onClose={() => setHelp(false)} /> : null}
    </div>
  );
}
