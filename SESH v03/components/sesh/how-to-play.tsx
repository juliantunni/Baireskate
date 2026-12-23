"use client";

import { useEffect } from "react";
import type { StickMove } from "@/lib/quests/types";
import { useDevice, type Device } from "@/lib/skate/input-device";
import { GyroToggle } from "./gyro-toggle";
import { StickDrawing } from "./stick-tip";
import { CloseButton } from "./ui/close-button";
import { GbcPanel, PanelTitle } from "./ui/pixel";

/** The two thumbs: the left one steers, the right one flicks a trick. */
const MOVE: StickMove = { stick: "izq", path: [[-0.75, 0], [0.75, 0]], label: "Te movés" };
const TRICK: StickMove = { stick: "der", path: [[0, 0.2], [0, -1]], label: "Trucos" };

/** How you move and do tricks, with each device. */
const HOW: Record<Device, string> = {
  touch: "Con tu dedo izquierdo te movés y con el otro hacés trucos.",
  keys: "Con WASD o las flechas te movés. Para los trucos, apretá el click izquierdo y arrastrá el mouse.",
  pad: "Con el stick izquierdo te movés y con el derecho hacés trucos.",
};

/** How to play: one short page. Esc (or the X, or a tap outside) closes it. */
export function HowToPlay({ onClose }: { onClose: () => void }) {
  const device = useDevice();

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
          <CloseButton onClick={onClose} />
        </div>

        <div className="flex items-end justify-around" role="img" aria-label={HOW[device]}>
          <StickDrawing move={MOVE} size="size-24" />
          <StickDrawing move={TRICK} size="size-24" />
        </div>

        <div className="flex flex-col gap-3 text-sm leading-snug">
          <p>{HOW[device]} La idea es que los descubras jugando... como sucede con el skate ¿no?</p>
          <p>
            Encadená las pruebas con <strong>grinds</strong>, <strong>slides</strong> y <strong>manuals</strong> para hacer <strong>Combos</strong>, ganar{" "}
            <strong>monedas</strong> y rankear en el top semanal. Podés canjear tus monedas por distintos personajes, tablas nuevas para personalizar, y muchos
            aerosoles para dejar tu marca en nuestro querido park.
          </p>
          <p>Desafiá a tus colegas en competencias y ganá prestigio para subir de nivel.</p>
          <p className="font-medium">Divertite y respetá al resto. El park es de todos y todas &lt;3</p>
        </div>

        {device === "touch" ? <GyroToggle /> : null}
      </GbcPanel>
    </div>
  );
}
