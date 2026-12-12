"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_PREFS, prefs } from "@/lib/skate/prefs";

const FLICKS: ReadonlyArray<readonly [string, string, string]> = [
  ["↑", "Ollie", "K"],
  ["↑ ↓", "Nollie", "I"],
  ["↖", "Kickflip", "J"],
  ["↗", "Heelflip", "L"],
  ["←", "Pop Shuvit", "U"],
  ["↓ ← ↑", "360 Flip", "O"],
  ["↓ → ↑", "Hardflip", "H"],
];

/** Flick-it gestures for the right stick (or the mouse: left click and drag). */
/** Goofy riders flick mirrored (the game reads the right stick so): left and right arrows swap. */
const MIRROR: Record<string, string> = { "↖": "↗", "↗": "↖", "←": "→", "→": "←" };
const mirrored = (gesture: string) => [...gesture].map((c) => MIRROR[c] ?? c).join("");

export function TrickTable() {
  const goofy = useSyncExternalStore(prefs.subscribe, prefs.get, () => DEFAULT_PREFS).stance === "goofy";
  return (
    <table className="w-full border-collapse text-left text-xs">
      <caption className="sr-only">Gestos del stick derecho</caption>
      <thead>
        <tr className="font-display text-[11px] uppercase">
          <th scope="col" className="border-b-2 border-ink pb-1">
            Flick
          </th>
          <th scope="col" className="border-b-2 border-ink pb-1">
            Truco
          </th>
        </tr>
      </thead>
      <tbody>
        {FLICKS.map(([gesture, trick]) => (
          <tr key={trick}>
            <td className="py-0.5 font-display text-[13px]">{goofy ? mirrored(gesture) : gesture}</td>
            <td className="py-0.5">{trick}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
