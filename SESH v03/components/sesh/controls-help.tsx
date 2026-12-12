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

/** Flick-it gestures for the right stick, with the keyboard key for each. */
/** Goofy riders flick mirrored (the game reads the right stick so): left and right arrows swap. */
const MIRROR: Record<string, string> = { "↖": "↗", "↗": "↖", "←": "→", "→": "←" };
const mirrored = (gesture: string) => [...gesture].map((c) => MIRROR[c] ?? c).join("");

export function TrickTable() {
  const goofy = useSyncExternalStore(prefs.subscribe, prefs.get, () => DEFAULT_PREFS).stance === "goofy";
  return (
    <table className="w-full border-collapse text-left text-xs">
      <caption className="sr-only">Gestos del stick derecho y teclas equivalentes</caption>
      <thead>
        <tr className="font-display text-[11px] uppercase">
          <th scope="col" className="border-b-2 border-ink pb-1">
            Flick
          </th>
          <th scope="col" className="border-b-2 border-ink pb-1">
            Truco
          </th>
          <th scope="col" className="border-b-2 border-ink pb-1 text-right">
            Tecla
          </th>
        </tr>
      </thead>
      <tbody>
        {FLICKS.map(([gesture, trick, key]) => (
          <tr key={trick}>
            <td className="py-0.5 font-display text-[13px]">{goofy ? mirrored(gesture) : gesture}</td>
            <td className="py-0.5">{trick}</td>
            <td className="py-0.5 text-right text-muted-foreground">{key}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
