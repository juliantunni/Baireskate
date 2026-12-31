"use client";

import { L } from "@/lib/i18n";
import { controls } from "@/lib/skate/input";
import { cn } from "@/lib/utils";
import { useGyro } from "./use-hud";

const LABELS = {
  on: L("Giroscopio: activado", "Gyroscope: on"),
  off: L("Giroscopio: apagado", "Gyroscope: off"),
  denied: L("Giroscopio: sin permiso", "Gyroscope: no permission"),
  unsupported: L("Giroscopio: no disponible", "Gyroscope: not available"),
};

/** Balance on grinds with the phone's tilt; iOS asks for permission from this tap. */
export function GyroToggle({ className }: { className?: string }) {
  const gyro = useGyro();
  const on = gyro === "on";
  const unavailable = gyro === "unsupported";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={unavailable}
      onClick={() => {
        if (on) controls.disableGyro();
        else void controls.enableGyro();
      }}
      className={cn(
        "flex items-center justify-between gap-3 rounded-lg border-[3px] border-ink bg-secondary px-3 py-2 text-left text-sm text-secondary-foreground",
        "focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim disabled:opacity-50",
        className,
      )}
    >
      <span>{LABELS[gyro]}</span>
      <span aria-hidden="true" className={cn("h-4 w-8 rounded-full border-2 border-ink p-0.5", on ? "bg-accent" : "bg-muted")}>
        <span className={cn("block size-2 rounded-full bg-ink transition-transform", on && "translate-x-4")} />
      </span>
    </button>
  );
}
