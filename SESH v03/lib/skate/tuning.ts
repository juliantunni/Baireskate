import { PHYS } from "./constants";

/**
 * Physics test sliders: which PHYS values can be tuned live, their ranges,
 * and the saved overrides (localStorage), so a feel can be tried, kept and
 * compared. The physics reads PHYS every step, so changes apply at once.
 */
export type TunableKey = keyof typeof PHYS;

export interface Tunable {
  key: TunableKey;
  label: string;
  min: number;
  max: number;
  step: number;
}

export const TUNABLE_GROUPS: readonly { title: string; items: readonly Tunable[] }[] = [
  {
    title: "Nitro de combos",
    items: [
      { key: "comboTrickBoost", label: "Velocidad por truco", min: 0, max: 10, step: 0.1 },
      { key: "comboTopSpeed", label: "Tope al bajar el combo", min: 100, max: 260, step: 1 },
      { key: "comboFull", label: "Combo para el tope (pts)", min: 10000, max: 500000, step: 5000 },
      { key: "nitroBailImpact", label: "Choque que te tira (con nitro)", min: 30, max: 200, step: 5 },
    ],
  },
  {
    title: "Modo chill",
    items: [
      { key: "chillSpeed", label: "Velocidad máxima (× la normal)", min: 0.4, max: 1, step: 0.01 },
      { key: "chillPush", label: "Tope del empuje (× el normal)", min: 0.4, max: 1, step: 0.01 },
      { key: "chillKick", label: "Fuerza del empuje (× la normal)", min: 0.3, max: 1.5, step: 0.05 },
    ],
  },
  {
    title: "Velocidad",
    items: [
      { key: "maxSpeed", label: "Velocidad máxima", min: 60, max: 320, step: 5 },
      { key: "pushTopSpeed", label: "Tope del empuje", min: 60, max: 240, step: 5 },
      { key: "kickGain", label: "Fuerza de un empuje", min: 10, max: 100, step: 1 },
      { key: "kickGainFast", label: "Empujes seguidos", min: 10, max: 120, step: 1 },
      { key: "rollFriction", label: "Fricción al rodar", min: 0, max: 60, step: 1 },
      { key: "turnRateFast", label: "Giro a velocidad", min: 1, max: 6, step: 0.1 },
    ],
  },
  {
    title: "Rampas y transiciones",
    items: [
      { key: "gravity", label: "Gravedad en pendientes", min: 200, max: 900, step: 10 },
      { key: "transitionPump", label: "Impulso al bajar transiciones", min: 1, max: 3.5, step: 0.05 },
      { key: "uphillEase", label: "Gravedad al subir rampas", min: 0.4, max: 1, step: 0.02 },
      { key: "launchScale", label: "Impulso al salir de rampas", min: 0.2, max: 1.2, step: 0.01 },
      { key: "maxLaunch", label: "Salida máxima de rampas", min: 50, max: 260, step: 5 },
      { key: "shellGravity", label: "Gravedad en tubo y cradle", min: 60, max: 400, step: 5 },
    ],
  },
  {
    title: "Saltos y aire",
    items: [
      { key: "ollieSpeed", label: "Altura del ollie", min: 40, max: 170, step: 1 },
      { key: "nollieSpeed", label: "Altura del nollie", min: 40, max: 170, step: 1 },
      { key: "airGravity", label: "Gravedad en el aire", min: 60, max: 420, step: 5 },
      { key: "spinRate", label: "Giro en el aire", min: 4, max: 20, step: 0.5 },
      { key: "landKeep", label: "Velocidad al aterrizar", min: 0.7, max: 1, step: 0.01 },
      { key: "bailFall", label: "Caída máxima sin golpe", min: 150, max: 400, step: 5 },
    ],
  },
  {
    title: "Grinds y manuals",
    items: [
      { key: "grindMinSpeed", label: "Velocidad mínima de grind", min: 5, max: 60, step: 1 },
      { key: "grindFriction", label: "Fricción en grinds", min: 0, max: 60, step: 1 },
      { key: "slideFriction", label: "Fricción en slides", min: 0, max: 90, step: 1 },
      { key: "balanceDrift", label: "Inestabilidad en grinds", min: 0.2, max: 3, step: 0.05 },
      { key: "manualDrift", label: "Inestabilidad en manuals", min: 0.2, max: 3, step: 0.05 },
      { key: "manualFatigue", label: "Fatiga: cada manual del combo", min: 0, max: 2, step: 0.05 },
      { key: "manualFriction", label: "Freno en manuals (× fricción)", min: 0, max: 2, step: 0.05 },
    ],
  },
];

// Bumped when the defaults change (old saved tweaks would otherwise override the new defaults).
const STORAGE_KEY = "sesh-phys-5";
const DEFAULTS: Record<string, number> = { ...(PHYS as unknown as Record<string, number>) };
const listeners = new Set<() => void>();
let version = 0;

function save(): void {
  try {
    const changed: Record<string, number> = {};
    for (const group of TUNABLE_GROUPS) for (const t of group.items) if (PHYS[t.key] !== DEFAULTS[t.key]) changed[t.key] = PHYS[t.key];
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(changed));
  } catch {
    // Storage blocked: the change still applies for this session.
  }
}

function notify(): void {
  version += 1;
  for (const l of listeners) l();
}

export const tuning = {
  get(key: TunableKey): number {
    return PHYS[key];
  },
  defaultOf(key: TunableKey): number {
    return DEFAULTS[key] ?? PHYS[key];
  },
  set(key: TunableKey, value: number): void {
    (PHYS as unknown as Record<string, number>)[key] = value;
    save();
    notify();
  },
  reset(): void {
    for (const [k, v] of Object.entries(DEFAULTS)) (PHYS as unknown as Record<string, number>)[k] = v;
    save();
    notify();
  },
  /** Anything changed from the defaults? */
  modified(): boolean {
    return TUNABLE_GROUPS.some((g) => g.items.some((t) => PHYS[t.key] !== DEFAULTS[t.key]));
  },
  /** Bring back the saved values (once, on the client). */
  load(): void {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as Record<string, number>;
      for (const group of TUNABLE_GROUPS) {
        for (const t of group.items) {
          const v = saved[t.key];
          if (typeof v === "number" && Number.isFinite(v)) (PHYS as unknown as Record<string, number>)[t.key] = v;
        }
      }
      notify();
    } catch {
      // Nothing saved, or unreadable: defaults.
    }
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  version(): number {
    return version;
  },
};

if (typeof window !== "undefined") tuning.load();
