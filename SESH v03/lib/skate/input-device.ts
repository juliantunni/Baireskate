import { useSyncExternalStore } from "react";
import { buttonName, gamepad, type PadAction } from "./gamepad";

/**
 * What you're playing with right now: fingers, keyboard and mouse, or a joystick. Everything that explains
 * a control says it for that one only, and follows you when you change (a laptop with a touch screen, a
 * phone with a joystick).
 */
export type Device = "touch" | "keys" | "pad";

/** The keys you play with: typing in the chat, or a phone's own keyboard, isn't playing on a computer. */
const GAME_KEYS = /^(Key[A-Z]|Arrow(Up|Down|Left|Right)|Space|Shift(Left|Right))$/;

let hand: "touch" | "keys" = "touch";
let started = false;
const listeners = new Set<() => void>();

function use(next: "touch" | "keys"): void {
  if (next === hand) return;
  hand = next;
  listeners.forEach((l) => l());
}

function start(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  hand = (window.matchMedia?.("(pointer: coarse)").matches ?? true) ? "touch" : "keys";
  const pointer = (event: PointerEvent) => use(event.pointerType === "mouse" ? "keys" : "touch");
  window.addEventListener("pointerdown", pointer, { capture: true, passive: true });
  window.addEventListener("pointermove", (event) => { if (event.pointerType === "mouse") use("keys"); }, { capture: true, passive: true });
  window.addEventListener("keydown", (event) => {
    const el = event.target;
    if (!event.isTrusted || !GAME_KEYS.test(event.code) || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return;
    use("keys");
  }, true);
}

export const inputDevice = {
  get(): Device {
    start();
    return gamepad.get().active ? "pad" : hand;
  },
  subscribe(listener: () => void): () => void {
    start();
    listeners.add(listener);
    const off = gamepad.subscribe(listener);
    return () => {
      listeners.delete(listener);
      off();
    };
  },
};

export const useDevice = (): Device => useSyncExternalStore(inputDevice.subscribe, inputDevice.get, () => "touch" as const);

/** The words for the device in use, out of a text written with `by` (device-words.ts). */
export function forDevice(text: string, device: Device = inputDevice.get()): string {
  const at = device === "touch" ? 0 : device === "keys" ? 1 : 2;
  return text
    .replace(/\{([^{}|]*)\|([^{}|]*)\|([^{}|]*)\}/g, (_, ...options: string[]) => options[at] ?? "")
    // (a joystick's button, whichever it's been given)
    .replace(/%(\w+)%/g, (_, action: string) => buttonName(gamepad.get().settings.buttons[action as PadAction] ?? null));
}
