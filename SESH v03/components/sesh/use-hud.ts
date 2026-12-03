"use client";

import { useSyncExternalStore } from "react";
import { sfx } from "@/lib/skate/audio/sfx";
import { hud, type HudSnapshot } from "@/lib/skate/hud-store";
import { controls, type GyroState } from "@/lib/skate/input";

export function useHud(): HudSnapshot {
  return useSyncExternalStore(hud.subscribe, hud.getSnapshot, hud.getServerSnapshot);
}

export function useMuted(): boolean {
  return useSyncExternalStore(sfx.subscribe, sfx.isMuted, () => false);
}

export function useGyro(): GyroState {
  return useSyncExternalStore(controls.subscribe, controls.getGyroState, () => "off" as GyroState);
}

export function formatPoints(points: number): string {
  return Math.round(points).toLocaleString("es-AR");
}

/** A combo multiplier: whole, or with one decimal (repeated tricks count for less), Argentine style: x7,3. */
export function formatMultiplier(m: number): string {
  return Number.isInteger(m) ? String(m) : m.toFixed(1).replace(".", ",");
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
