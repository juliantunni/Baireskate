/**
 * The game's look, tunable while playing (the "Filtros" panel: local and preview only, to try
 * aesthetics and camera deformations). Read by the engine every frame; kept on this device.
 * The defaults are the game as it ships.
 */
export const LOOK_FIELDS = [
  { group: "Cámara", key: "distance", name: "Distancia", min: 0.4, max: 2, step: 0.01, def: 1 },
  { group: "Cámara", key: "fov", name: "Campo de visión (°)", min: -25, max: 40, step: 1, def: 0 },
  { group: "Cámara", key: "fisheye", name: "Ojo de pez", min: 0, max: 1.5, step: 0.01, def: 0.32 },
  { group: "Cámara", key: "fisheyeHigh", name: "Ojo de pez (alta)", min: 0, max: 1.5, step: 0.01, def: 0.08 },
  { group: "Velocidad", key: "speedFrom", name: "Desde (velocidad)", min: 0, max: 1.2, step: 0.01, def: 0.45 },
  { group: "Velocidad", key: "speedZoom", name: "Se acerca", min: 0, max: 0.8, step: 0.01, def: 0.25 },
  { group: "Velocidad", key: "speedBend", name: "Ojo de pez extra", min: 0, max: 2, step: 0.01, def: 0.9 },
  { group: "Velocidad", key: "speedFov", name: "Campo extra (°)", min: 0, max: 50, step: 1, def: 18 },
  { group: "Velocidad", key: "speedLines", name: "Líneas de velocidad", min: 0, max: 1, step: 0.01, def: 1 },
  { group: "Imagen", key: "brightness", name: "Brillo", min: -0.4, max: 0.4, step: 0.01, def: 0 },
  { group: "Imagen", key: "contrast", name: "Contraste", min: 0.5, max: 1.8, step: 0.01, def: 1 },
  { group: "Imagen", key: "saturation", name: "Saturación", min: 0, max: 2, step: 0.01, def: 1 },
  { group: "Imagen", key: "warmth", name: "Temperatura", min: -0.3, max: 0.3, step: 0.01, def: 0 },
  { group: "Imagen", key: "vignette", name: "Viñeta", min: 0, max: 1, step: 0.01, def: 0 },
  { group: "Imagen", key: "chroma", name: "Aberración cromática", min: 0, max: 6, step: 0.1, def: 0 },
  { group: "Imagen", key: "grain", name: "Grano", min: 0, max: 0.3, step: 0.01, def: 0 },
  { group: "Imagen", key: "posterize", name: "Posterizar (0 = no)", min: 0, max: 16, step: 1, def: 0 },
  { group: "Imagen", key: "ink", name: "Grosor de línea", min: 0, max: 3, step: 0.05, def: 1 },
] as const;

export type LookKey = (typeof LOOK_FIELDS)[number]["key"];
export type Look = Record<LookKey, number>;

const KEY = "sesh-look";
export const LOOK_DEFAULTS = Object.fromEntries(LOOK_FIELDS.map((f) => [f.key, f.def])) as Look;

let current: Look = { ...LOOK_DEFAULTS };
const listeners = new Set<() => void>();
if (typeof window !== "undefined") {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Look>;
    for (const f of LOOK_FIELDS) {
      const v = Number(saved[f.key]);
      if (Number.isFinite(v)) current[f.key] = Math.min(f.max, Math.max(f.min, v));
    }
  } catch {
    // Defaults.
  }
}

export const look = {
  get: (): Look => current,
  set(patch: Partial<Look>): void {
    current = { ...current, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(current));
    } catch {
      // Not kept; still applies now.
    }
    listeners.forEach((l) => l());
  },
  reset(): void {
    current = { ...LOOK_DEFAULTS };
    try {
      localStorage.removeItem(KEY);
    } catch {
      // Nothing kept.
    }
    listeners.forEach((l) => l());
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
