/**
 * The game's look, tunable while playing (the "Filtros" panel: local and preview only, to try
 * aesthetics and camera deformations). Read by the engine every frame; kept on this device.
 * The defaults are the game as it ships.
 */
export const LOOK_FIELDS = [
  // (the angle: 0 looks level, 90 straight down; the height moves the whole camera, what it looks at too)
  { group: "Cámara baja", key: "pitch", name: "Ángulo (°)", min: 2, max: 40, step: 0.5, def: 16 },
  { group: "Cámara baja", key: "lift", name: "Altura", min: -8, max: 40, step: 0.5, def: 0 },
  { group: "Cámara baja", key: "distance", name: "Distancia", min: 0.4, max: 2, step: 0.01, def: 1 },
  { group: "Cámara baja", key: "fov", name: "Campo de visión (°)", min: -25, max: 40, step: 1, def: 0 },
  { group: "Cámara baja", key: "fisheye", name: "Ojo de pez", min: 0, max: 1.5, step: 0.01, def: 0.32 },
  { group: "Cámara alta", key: "pitchHigh", name: "Ángulo (°)", min: 20, max: 85, step: 0.5, def: 46 },
  { group: "Cámara alta", key: "liftHigh", name: "Altura", min: -20, max: 60, step: 0.5, def: 0 },
  { group: "Cámara alta", key: "distanceHigh", name: "Distancia", min: 0.4, max: 2, step: 0.01, def: 1 },
  { group: "Cámara alta", key: "fovHigh", name: "Campo de visión (°)", min: -25, max: 40, step: 1, def: 0 },
  { group: "Cámara alta", key: "fisheyeHigh", name: "Ojo de pez", min: 0, max: 1.5, step: 0.01, def: 0.08 },
  // (the low camera, down in the deep end: it rises to these and comes back on the way out)
  // (1: it doesn't rise; the low camera goes on behind you as anywhere else, and the rest of these do nothing)
  { group: "Deep end (cámara baja)", key: "deepFollow", name: "Seguir como siempre", min: 0, max: 1, step: 1, def: 0 },
  { group: "Deep end (cámara baja)", key: "pitchDeep", name: "Ángulo (°)", min: 5, max: 85, step: 0.5, def: 46 },
  { group: "Deep end (cámara baja)", key: "liftDeep", name: "Altura", min: -20, max: 60, step: 0.5, def: 0 },
  { group: "Deep end (cámara baja)", key: "distanceDeep", name: "Distancia", min: 0.4, max: 2, step: 0.01, def: 1 },
  { group: "Deep end (cámara baja)", key: "fovDeep", name: "Campo de visión (°)", min: -25, max: 40, step: 1, def: 0 },
  { group: "Deep end (cámara baja)", key: "fisheyeDeep", name: "Ojo de pez", min: 0, max: 1.5, step: 0.01, def: 0.32 },
  // (at full speed, on top of each camera's own)
  { group: "Velocidad · cámara baja", key: "speedFrom", name: "Desde (velocidad)", min: 0, max: 1.2, step: 0.01, def: 0.45 },
  { group: "Velocidad · cámara baja", key: "speedPitch", name: "Ángulo extra (°)", min: -30, max: 40, step: 0.5, def: 0 },
  { group: "Velocidad · cámara baja", key: "speedLift", name: "Altura extra", min: -15, max: 40, step: 0.5, def: 0 },
  { group: "Velocidad · cámara baja", key: "speedZoom", name: "Se acerca", min: -0.8, max: 0.8, step: 0.01, def: 0.25 },
  { group: "Velocidad · cámara baja", key: "speedFov", name: "Campo extra (°)", min: 0, max: 50, step: 1, def: 18 },
  { group: "Velocidad · cámara baja", key: "speedBend", name: "Ojo de pez extra", min: 0, max: 2, step: 0.01, def: 0.9 },
  { group: "Velocidad · cámara baja", key: "speedLines", name: "Líneas de velocidad", min: 0, max: 1, step: 0.01, def: 1 },
  { group: "Velocidad · cámara alta", key: "speedFromHigh", name: "Desde (velocidad)", min: 0, max: 1.2, step: 0.01, def: 0.84 },
  { group: "Velocidad · cámara alta", key: "speedPitchHigh", name: "Ángulo extra (°)", min: -45, max: 40, step: 0.5, def: 0 },
  { group: "Velocidad · cámara alta", key: "speedLiftHigh", name: "Altura extra", min: -20, max: 60, step: 0.5, def: 0 },
  { group: "Velocidad · cámara alta", key: "speedZoomHigh", name: "Se acerca", min: -0.8, max: 0.8, step: 0.01, def: 0 },
  { group: "Velocidad · cámara alta", key: "speedFovHigh", name: "Campo extra (°)", min: 0, max: 50, step: 1, def: 0 },
  { group: "Velocidad · cámara alta", key: "speedBendHigh", name: "Ojo de pez extra", min: 0, max: 2, step: 0.01, def: 0 },
  { group: "Velocidad · cámara alta", key: "speedLinesHigh", name: "Líneas de velocidad", min: 0, max: 1, step: 0.01, def: 0 },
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
/** The look Julián picked (22-dic) for each kind of device: phones (touch), and computers and TVs. */
const SHARED: Partial<Look> = { speedFrom: 0.84, saturation: 1.27, vignette: 0.18, chroma: 2.7, grain: 0.07, ink: 0.65 };
const SCREEN: Partial<Look> = { ...SHARED, distance: 0.72, distanceHigh: 0.72, distanceDeep: 0.72, fov: 12, fovHigh: 12, fovDeep: 12, fisheye: 0.23, fisheyeDeep: 0.23, fisheyeHigh: 0.62, speedZoom: 0.46, speedBend: 2, speedFov: 39 };
const PHONE: Partial<Look> = { ...SHARED, distance: 0.7, distanceHigh: 0.7, distanceDeep: 0.7, fov: 16, fovHigh: 16, fovDeep: 16, fisheye: 0.37, fisheyeDeep: 0.37, fisheyeHigh: 0.37, speedZoom: 0.17, speedBend: 1.53, speedFov: 50 };
export const LOOK_ON_PHONE = (() => {
  try {
    return typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
  } catch {
    return false;
  }
})();
export const LOOK_DEFAULTS = { ...Object.fromEntries(LOOK_FIELDS.map((f) => [f.key, f.def])), ...(LOOK_ON_PHONE ? PHONE : SCREEN) } as Look;

let current: Look = { ...LOOK_DEFAULTS };
const listeners = new Set<() => void>();
/** How long what you're tuning stays on screen after you let go of the slider (ms). */
const SHOW_MS = 2500;
let shown: { what: "speed" | "deep"; until: number } | null = null;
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
  /** The panel is moving something only seen flat out or down in the deep end: show it for a moment, standing still. */
  show(what: "speed" | "deep" | null): void {
    shown = what && { what, until: performance.now() + SHOW_MS };
  },
  showing: (): "speed" | "deep" | null => (shown && performance.now() < shown.until ? shown.what : null),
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
