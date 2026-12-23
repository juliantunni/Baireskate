"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Gamepad2 } from "lucide-react";
import { DEFAULT_PAD, PAD_ACTIONS, buttonName, gamepad, type PadSettings } from "@/lib/skate/gamepad";
import { cn } from "@/lib/utils";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";

const useGamepad = () => useSyncExternalStore(gamepad.subscribe, gamepad.get, gamepad.get);

const AXES: readonly { id: keyof PadSettings["axes"]; name: string }[] = [
  { id: "lx", name: "Stick izq. horizontal" },
  { id: "ly", name: "Stick izq. vertical" },
  { id: "rx", name: "Stick der. horizontal" },
  { id: "ry", name: "Stick der. vertical" },
];

const SMALL = "rounded-md border-[3px] border-ink px-2 py-1 font-display text-[11px] uppercase leading-none shadow-[2px_2px_0_0_var(--ink)]";

/** Joystick settings: dead zones, sticks (which axis, invert, swap) and every button. */
export function GamepadSettings({ onClose }: { onClose: () => void }) {
  const view = useGamepad();
  const st = view.settings;
  // (the latest onClose, so the key listener isn't torn down and set up again on every render)
  const close = useRef(onClose);
  close.current = onClose;
  // Escape (or B) closes; while waiting for a button, it cancels that instead.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      if (gamepad.get().capturing) gamepad.cancelCapture();
      else close.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      gamepad.cancelCapture();
    };
  }, []);

  const cap = view.capturing;

  return (
    <div data-pad-menu className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-ink/70 p-4">
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="pad-title" className="flex max-h-[calc(100dvh-2rem)] w-full max-w-sm flex-col gap-4 overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <PanelTitle id="pad-title">Joystick</PanelTitle>
            <span className="text-sm leading-snug text-muted-foreground">
              {view.connected ? `Conectado: ${view.name}` : "No hay ningún joystick conectado. Enchufalo o prendelo y apretá un botón."}
            </span>
          </div>
          <Gamepad2 className={cn("size-7 shrink-0", view.connected ? "text-[#2fbf71]" : "text-muted-foreground")} aria-hidden="true" />
        </div>

        {cap ? (
          <p className="rounded-lg border-[3px] border-ink bg-accent px-3 py-2 text-sm font-bold leading-snug" role="status">
            {cap.kind === "button" ? `Apretá el botón para "${PAD_ACTIONS.find((a) => a.id === cap.action)?.name}"…` : `Mové el stick para "${AXES.find((a) => a.id === cap.axis)?.name}"…`} (Esc cancela)
          </p>
        ) : null}

        <section className="flex flex-col gap-3">
          <h3 className="font-display text-xs uppercase">Sticks</h3>
          <Deadzone label="Zona muerta izq." value={st.deadzoneLeft} onChange={(v) => gamepad.setSettings({ deadzoneLeft: v })} />
          <Deadzone label="Zona muerta der." value={st.deadzoneRight} onChange={(v) => gamepad.setSettings({ deadzoneRight: v })} />
          <div className="grid grid-cols-1 gap-1.5">
            <Toggle label="Invertir vertical izq." on={st.invertLeftY} onClick={() => gamepad.setSettings({ invertLeftY: !st.invertLeftY })} />
            <Toggle label="Invertir vertical der." on={st.invertRightY} onClick={() => gamepad.setSettings({ invertRightY: !st.invertRightY })} />
            <Toggle label="Intercambiar sticks" on={st.swapSticks} onClick={() => gamepad.setSettings({ swapSticks: !st.swapSticks })} />
          </div>
          <ul className="flex flex-col gap-1.5">
            {AXES.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 text-sm">
                <span>{a.name}</span>
                <button type="button" className={cn(SMALL, cap?.kind === "axis" && cap.axis === a.id ? "bg-accent" : "bg-card")} onClick={() => gamepad.captureAxis(a.id)}>
                  Eje {st.axes[a.id]}
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="font-display text-xs uppercase">Botones</h3>
          <p className="text-xs leading-snug text-muted-foreground">Elegí un botón de la lista y después apretá el del joystick.</p>
          <ul className="flex flex-col gap-1.5">
            <li className="flex items-center justify-between gap-2 text-sm">
              <span>Movimiento</span>
              <span className="font-display text-xs uppercase">Stick izq.</span>
            </li>
            <li className="flex items-center justify-between gap-2 text-sm">
              <span>Trucos</span>
              <span className="font-display text-xs uppercase">Stick der.</span>
            </li>
            {PAD_ACTIONS.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 text-sm">
                <span>{a.name}</span>
                <button
                  type="button"
                  aria-label={`${a.name}: ${buttonName(st.buttons[a.id])}. Cambiar`}
                  className={cn(SMALL, "min-w-14", cap?.kind === "button" && cap.action === a.id ? "bg-accent" : "bg-card")}
                  onClick={() => gamepad.captureButton(a.id)}
                >
                  {buttonName(st.buttons[a.id])}
                </button>
              </li>
            ))}
          </ul>
          <p className="text-xs leading-snug text-muted-foreground">En los menús: cruz o stick izq. para moverte, A elige, B vuelve. Patinando, las flechas de la cruz que no usás llevan a los botones de la pantalla (competencias, duelos, Christian); B vuelve a patinar.</p>
        </section>

        <div className="grid grid-cols-2 gap-2">
          <PixelButton tone="paper" onClick={() => gamepad.resetSettings()} disabled={JSON.stringify(st) === JSON.stringify(DEFAULT_PAD)}>
            Por defecto
          </PixelButton>
          <PixelButton autoFocus onClick={onClose}>
            Listo
          </PixelButton>
        </div>
      </GbcPanel>
    </div>
  );
}

function Deadzone({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="flex justify-between">
        <span>{label}</span>
        <span className="font-display tabular-nums">{Math.round(value * 100)}%</span>
      </span>
      <input type="range" min={0} max={0.6} step={0.02} value={value} onChange={(e) => onChange(Number(e.target.value))} className="accent-[var(--primary)]" />
    </label>
  );
}

function Toggle({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn(SMALL, "flex justify-between py-1.5 text-left", on ? "bg-secondary" : "bg-card text-muted-foreground")}>
      <span>{label}</span>
      <span>{on ? "Sí" : "No"}</span>
    </button>
  );
}

/**
 * A joystick plugged in or out: a notice for a few seconds; while you're
 * playing with it, a small badge (bottom centre) that opens its settings (back
 * on the keyboard, mouse or a touch, it goes, as the on-screen sticks come back).
 */
export function GamepadBadge() {
  const view = useGamepad();
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!view.change) return;
    const text = view.change.connected ? `Joystick conectado: ${view.change.name}` : "Joystick desconectado";
    setNotice({ id: view.change.id, text });
    const t = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(t);
  }, [view.change]);

  return (
    <>
      {notice ? (
        <div key={notice.id} role="status" className="pointer-events-none fixed left-1/2 top-16 z-50 flex -translate-x-1/2 items-center gap-2 rounded-lg border-[3px] border-ink bg-card px-3 py-2 text-sm font-bold shadow-[3px_3px_0_0_var(--ink)]">
          <Gamepad2 className={cn("size-5", view.connected ? "text-[#2fbf71]" : "text-muted-foreground")} aria-hidden="true" />
          {notice.text}
        </div>
      ) : null}
      {view.connected && view.active ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title={`${view.name}: ajustes del joystick`}
          aria-label={`Joystick conectado (${view.name}). Ajustes`}
          className="pointer-events-auto fixed bottom-[max(0.5rem,env(safe-area-inset-bottom))] left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full border-[3px] border-ink bg-card px-2.5 py-1 font-display text-[11px] uppercase leading-none text-ink shadow-[2px_2px_0_0_var(--ink)]"
        >
          <Gamepad2 className="size-4 text-[#2fbf71]" aria-hidden="true" />
          Joystick
        </button>
      ) : null}
      {open ? <GamepadSettings onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** The on-screen sticks step aside while you play with a joystick. */
export function usePadActive(): boolean {
  return useGamepad().active;
}
