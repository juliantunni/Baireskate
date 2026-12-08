/**
 * The player's choices on the start screen: who rides (squirrel, rat, cat or
 * cockroach), their natural stance (regular or goofy) and the time of day
 * (morning, sunset or night under the park's lights), and where in the park
 * to start, and the name the other players see. Kept on the device.
 */
import { AREAS } from "./world";
export type CharacterId = "ardilla" | "rata" | "gato" | "cucaracha";
export type NaturalStance = "regular" | "goofy";
export type TimeOfDay = "manana" | "atardecer" | "noche";

export interface Prefs {
  character: CharacterId;
  stance: NaturalStance;
  time: TimeOfDay;
  /** Starting area (an id from the map's areas). */
  area: string;
  /** Your name over your head for the other players (empty: "Skater"). */
  name: string;
}

export const NAME_MAX = 16;
const cleanName = (value: unknown): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trimStart().slice(0, NAME_MAX) : "");

/** In the order the start screen shows them: the cockroach (everyone's) first, then by price. */
export const CHARACTERS: readonly { id: CharacterId; name: string }[] = [
  { id: "cucaracha", name: "Cucaracha" },
  { id: "rata", name: "Rata" },
  { id: "gato", name: "Gato" },
  { id: "ardilla", name: "Ardilla" },
];
export const STANCES: readonly { id: NaturalStance; name: string }[] = [
  { id: "regular", name: "Regular" },
  { id: "goofy", name: "Goofy" },
];
export const TIMES: readonly { id: TimeOfDay; name: string }[] = [
  { id: "manana", name: "Mañana" },
  { id: "atardecer", name: "Atardecer" },
  { id: "noche", name: "Noche" },
];

const KEY = "sesh-prefs";
export const START_AREAS: readonly { id: string; name: string }[] = AREAS.map((a) => ({ id: a.id, name: a.name }));

const DEFAULTS: Prefs = { character: "cucaracha", stance: "regular", time: "manana", area: AREAS[0]?.id ?? "spawn", name: "" };
let current: Prefs = DEFAULTS;
const listeners = new Set<() => void>();

if (typeof window !== "undefined") {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>;
    current = {
      character: CHARACTERS.some((c) => c.id === saved.character) ? saved.character! : DEFAULTS.character,
      stance: STANCES.some((c) => c.id === saved.stance) ? saved.stance! : DEFAULTS.stance,
      time: TIMES.some((c) => c.id === saved.time) ? saved.time! : DEFAULTS.time,
      area: AREAS.some((a) => a.id === saved.area) ? saved.area! : DEFAULTS.area,
      name: cleanName(saved.name),
    };
  } catch {
    // Nothing saved: defaults.
  }
}

export const prefs = {
  get(): Prefs {
    return current;
  },
  set(patch: Partial<Prefs>): void {
    current = { ...current, ...patch, ...(patch.name === undefined ? {} : { name: cleanName(patch.name) }) };
    try {
      window.localStorage.setItem(KEY, JSON.stringify(current));
    } catch {
      // Not saved; still applies now.
    }
    for (const l of listeners) l();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Goofy: right foot forward, so the figure is mirrored and frontside / backside swap. */
  goofy(): boolean {
    return current.stance === "goofy";
  },
};

export const DEFAULT_PREFS = DEFAULTS;
