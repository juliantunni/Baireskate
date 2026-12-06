"use client";

import { useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { TUNABLE_GROUPS, tuning } from "@/lib/skate/tuning";

/** Shows a slider value with as many decimals as its step has. */
function show(value: number, step: number): string {
  const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  return value.toFixed(decimals);
}

/**
 * Physics test sliders: tune speed, pushing, ramps, jumps, gravity and grinds
 * while you ride. Changes apply at once and are kept on this device.
 */
export function PhysicsPanel({ onClose }: { onClose: () => void }) {
  useSyncExternalStore(tuning.subscribe, tuning.version, () => 0);

  return (
    <aside
      aria-label="Ajustes de física"
      className="pointer-events-auto absolute inset-y-2 right-2 z-30 flex w-72 max-w-[calc(100vw-1rem)] flex-col rounded-lg border-[3px] border-ink bg-card/95 text-card-foreground shadow-[3px_4px_0_0_var(--ink)]"
    >
      <header className="flex items-center justify-between gap-2 border-b-4 border-ink px-3 py-2">
        <h2 className="font-display text-[13px] uppercase leading-none">Física (prueba)</h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => tuning.reset()}
            className="rounded-lg border-2 border-ink bg-secondary px-2 py-1 font-display text-[11px] uppercase leading-none"
          >
            Restablecer
          </button>
          <button type="button" onClick={onClose} aria-label="Cerrar ajustes de física" className="flex size-7 items-center justify-center rounded-lg border-2 border-ink bg-card">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      </header>
      <div className="flex flex-col gap-4 overflow-y-auto px-3 py-3">
        {TUNABLE_GROUPS.map((group) => (
          <section key={group.title} className="flex flex-col gap-3">
            <h3 className="font-display text-[11px] uppercase leading-none text-muted-foreground">{group.title}</h3>
            {group.items.map((t) => {
              const value = tuning.get(t.key);
              const changed = value !== tuning.defaultOf(t.key);
              const id = `phys-${t.key}`;
              return (
                <div key={t.key} className="flex flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor={id} className="text-xs leading-tight">
                      {t.label}
                    </label>
                    <span className={`font-display text-[12px] tabular-nums ${changed ? "text-primary" : "text-muted-foreground"}`}>{show(value, t.step)}</span>
                  </div>
                  <input
                    id={id}
                    type="range"
                    min={t.min}
                    max={t.max}
                    step={t.step}
                    value={value}
                    onChange={(event) => tuning.set(t.key, Number(event.target.value))}
                    onDoubleClick={() => tuning.set(t.key, tuning.defaultOf(t.key))}
                    className="h-6 w-full touch-pan-y accent-[var(--primary)]"
                  />
                </div>
              );
            })}
          </section>
        ))}
        <p className="text-[14px] leading-snug text-muted-foreground">Doble clic en un control lo vuelve a su valor original. Los cambios se guardan en este dispositivo.</p>
      </div>
    </aside>
  );
}
