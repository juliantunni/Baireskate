"use client";

import { X } from "lucide-react";
import { useEffect, useState } from "react";
import type { StickMove } from "@/lib/quests/types";
import { GyroToggle } from "./gyro-toggle";
import { StickDrawing } from "./stick-tip";
import { GbcPanel, PanelTitle } from "./ui/pixel";

/** The two thumbs: the left one steers, the right one flicks a trick. */
const MOVE: StickMove = { stick: "izq", path: [[-0.75, 0], [0.75, 0]], label: "Te movés" };
const TRICK: StickMove = { stick: "der", path: [[0, 0.2], [0, -1]], label: "Trucos" };

/** How to play: one short page. Esc (or the X, or a tap outside) closes it. */
export function HowToPlay({ onClose }: { onClose: () => void }) {
  // Phones and tablets: the gyro switch; computers: a line on the keyboard, mouse and joystick.
  const [touch] = useState(() => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <div
      data-pad-menu
      className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-ink/70 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="howto-title" className="flex max-h-full w-full max-w-sm flex-col gap-4 overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-3">
          <PanelTitle id="howto-title">Cómo jugar</PanelTitle>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="flex size-9 shrink-0 items-center justify-center rounded-lg border-[3px] border-ink bg-card focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim shadow-[3px_3px_0_0_var(--ink)]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex items-end justify-around" role="img" aria-label="Con el pulgar izquierdo te movés; con el derecho deslizás para hacer trucos">
          <StickDrawing move={MOVE} size="size-24" />
          <StickDrawing move={TRICK} size="size-24" />
        </div>

        <div className="flex flex-col gap-3 text-sm leading-snug">
          <p>Con tu dedo izquierdo te movés y con el otro hacés trucos. La idea es que los descubras jugando... como sucede con el skate ¿no?</p>
          {!touch ? (
            <p className="text-xs text-muted-foreground">
              En la compu: WASD o flechas para moverte, y arrastrá con click izquierdo para los trucos. Con joystick, los dos sticks.
            </p>
          ) : null}
          <p>
            Encadená las pruebas con <strong>grinds</strong>, <strong>slides</strong> y <strong>manuals</strong> para hacer <strong>Combos</strong>, ganar{" "}
            <strong>monedas</strong> y rankear en el top semanal. Podés canjear tus monedas por distintos personajes, tablas nuevas para personalizar, y muchos
            aerosoles para dejar tu marca en nuestro querido park.
          </p>
          <p>Desafiá a tus colegas en competencias y ganá prestigio para subir de nivel.</p>
          <p className="font-medium">Divertite y respetá al resto. El park es de todos y todas &lt;3</p>
        </div>

        {touch ? <GyroToggle /> : null}
      </GbcPanel>
    </div>
  );
}
