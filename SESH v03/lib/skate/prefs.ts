/**
 * The player's choices on the start screen: who rides (squirrel, rat, cat or
 * cockroach), their natural stance (regular or goofy) and the time of day
 * (morning, sunset or night under the park's lights), and where in the park
 * to start, and the name the other players see. Kept on the device.
 */
import { LEVEL } from "./level";
import { AREAS } from "./world";
/**
 * The riders: the cats (made in Blender, public/models/riders) for players signed in with
 * Google, the cockroach for guests. The squirrel, the rat and the old cat are only NPCs and older
 * saves now.
 */
/** The riders there are: Julián's models (public/models/riders), nothing else. */
export type CharacterId = "gato_negro" | "gato_gris" | "gato_blanco" | "gato_bru" | "gato_persia" | "gato_brunito" | "gato_garfield" | "gato_vaca" | "cucaracha";
export type PlayerCat = "gato_negro" | "gato_gris" | "gato_blanco" | "gato_bru" | "gato_persia" | "gato_brunito" | "gato_garfield" | "gato_vaca";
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

/** Every rider the game can draw (what a remote player can be). */
/** The names are ours, for the internal tools: characters have no name in the game (the player gives theirs). */
export const CHARACTERS: readonly { id: CharacterId; name: string }[] = [
  { id: "gato_negro", name: "Gato negro" },
  { id: "gato_gris", name: "Gato gris" },
  { id: "gato_blanco", name: "Gato blanco" },
  { id: "gato_bru", name: "Gato bru" },
  { id: "gato_persia", name: "Gato persa" },
  { id: "gato_brunito", name: "Gato brunito" },
  { id: "gato_garfield", name: "Gato naranja" },
  { id: "gato_vaca", name: "Gato vaca" },
  { id: "cucaracha", name: "Cucaracha" },
];
/** What a player signed in with Google picks from, in the start screen's order (the guest rides the cockroach). */
export const PLAYER_CATS: readonly { id: PlayerCat; name: string }[] = CHARACTERS.filter((c): c is { id: PlayerCat; name: string } => c.id.startsWith("gato_"));
export const isPlayerCat = (id: string): id is PlayerCat => PLAYER_CATS.some((c) => c.id === id);
/**
 * On the wire (the live server and the combo ranking only knew the first four ids): the first three cats
 * go as one of the old ids, read back on the other side; the newer ones as themselves (an old game sees
 * them as the black cat).
 */
const WIRE: Record<string, string> = { gato_negro: "gato", gato_gris: "rata", gato_blanco: "ardilla" };
export const toWire = (id: CharacterId): string => WIRE[id] ?? id;
/** Any id, as kept or sent anywhere (old saves, the server, an old game): the rider it is now. */
export function toCharacter(v: unknown): CharacterId {
  return CHARACTERS.some((c) => c.id === v) ? (v as CharacterId) : fromWire(v);
}
export function fromWire(v: unknown): CharacterId {
  const back = Object.entries(WIRE).find(([, w]) => w === v)?.[0] as CharacterId | undefined;
  return back ?? (v === "cucaracha" || v === "gato_bru" || v === "gato_persia" || v === "gato_brunito" || v === "gato_garfield" || v === "gato_vaca" ? v : "gato_negro");
}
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

const DEFAULTS: Prefs = { character: "gato_negro", stance: "regular", time: "manana", area: AREAS[0]?.id ?? "spawn", name: "" };
let current: Prefs = DEFAULTS;
const listeners = new Set<() => void>();

if (typeof window !== "undefined") {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>;
    current = {
      // (an older pick, the rat or the squirrel: the black cat)
      character: saved.character === "cucaracha" || isPlayerCat(String(saved.character)) ? saved.character! : DEFAULTS.character,
      stance: STANCES.some((c) => c.id === saved.stance) ? saved.stance! : DEFAULTS.stance,
      time: TIMES.some((c) => c.id === saved.time) ? saved.time! : DEFAULTS.time,
      area: AREAS.some((a) => a.id === saved.area) ? saved.area! : DEFAULTS.area,
      name: cleanName(saved.name),
    };
  } catch {
    // Nothing saved: defaults.
  }
}

/** Someone's picked a rider on this device before (on a first visit the default is nobody's pick yet). */
let picked = false;
if (typeof window !== "undefined") {
  try {
    picked = "character" in (JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as object);
  } catch {
    // Nobody.
  }
}
export const pickedRider = (): CharacterId | null => (picked ? current.character : null);

export const prefs = {
  get(): Prefs {
    return current;
  },
  set(patch: Partial<Prefs>): void {
    current = { ...current, ...patch, ...(patch.name === undefined ? {} : { name: cleanName(patch.name) }) };
    try {
      // (what's picked on a level is for the level: its starts aren't Villa Luro's)
      if (!LEVEL) window.localStorage.setItem(KEY, JSON.stringify(current));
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

// (tests in dev: change the picks from the page)
if (typeof window !== "undefined" && process.env.NODE_ENV === "development") (window as unknown as { __prefs?: typeof prefs }).__prefs = prefs;
