import { chill } from "./chill";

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
  // (Julián 28-dic: in the cradle the camera stays out of its hood, in front of its mouth, looking in at you; both cameras)
  // (distance: out from its mouth (the hood's open face) over the bowl; height: above the deck; follow: how much it slides sideways with
  // you, 0 to 1; field of view: added to the camera's own while there)
  { group: "Cradle", key: "cradleCam", name: "Cámara afuera", min: 0, max: 1, step: 1, def: 1 },
  { group: "Cradle", key: "cradleOut", name: "Distancia", min: 0, max: 120, step: 1, def: 30 },
  { group: "Cradle", key: "cradleUp", name: "Altura", min: -20, max: 60, step: 0.5, def: 2 },
  { group: "Cradle", key: "cradleSide", name: "Seguir de costado", min: 0, max: 1, step: 0.05, def: 0.45 },
  { group: "Cradle", key: "cradleFov", name: "Campo de visión (°)", min: -40, max: 20, step: 1, def: -22 },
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
  // (in metres from the camera; with the high camera, "En cámara alta" of it)
  { group: "Niebla", key: "fogNear", name: "Empieza a (m)", min: 0, max: 150, step: 1, def: 30 },
  { group: "Niebla", key: "fogFar", name: "Tapa a (m)", min: 20, max: 300, step: 1, def: 150 },
  { group: "Niebla", key: "fogAmount", name: "Cantidad", min: 0, max: 1, step: 0.01, def: 0.7 },
  { group: "Niebla", key: "fogHigh", name: "En cámara alta", min: 0, max: 1, step: 0.01, def: 0.5 },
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
/** The look Julián picked (23-dic) for each kind of device: phones (touch), and computers and TVs. */
const SHARED: Partial<Look> = {
  distance: 0.58, fov: 24, fisheye: 0.24,
  pitchHigh: 37, liftHigh: -10.5, distanceHigh: 0.72, fovHigh: 8, fisheyeHigh: 0.21,
  deepFollow: 1,
  speedFrom: 0.8, speedFov: 50, speedBend: 1.55,
  speedFromHigh: 0.82, speedPitchHigh: -14.5, speedLiftHigh: 0.5, speedZoomHigh: 0.48, speedFovHigh: 43, speedBendHigh: 1.01,
  saturation: 1.27, vignette: 0.18, chroma: 2.7, grain: 0.07, ink: 0.65,
};
const SCREEN: Partial<Look> = {
  ...SHARED,
  pitch: 21.5, lift: -6,
  pitchDeep: 28.5, liftDeep: -13.5, distanceDeep: 0.63, fovDeep: 4, fisheyeDeep: 0,
  speedPitch: 1.5, speedLift: 1, speedZoom: 0.25,
  fogNear: 0, fogFar: 31, fogAmount: 0.45, fogHigh: 1,
};
const PHONE: Partial<Look> = {
  ...SHARED,
  pitch: 17.5, lift: -4.5,
  pitchDeep: 40, liftDeep: -20, distanceDeep: 0.55, fovDeep: 24, fisheyeDeep: 0.09,
  speedPitch: 6, speedLift: -2, speedZoom: 0.31,
  fogNear: 8, fogFar: 30, fogAmount: 0.36, fogHigh: 1,
};
export const LOOK_ON_PHONE = (() => {
  try {
    return typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
  } catch {
    return false;
  }
})();
export const LOOK_DEFAULTS = { ...Object.fromEntries(LOOK_FIELDS.map((f) => [f.key, f.def])), ...(LOOK_ON_PHONE ? PHONE : SCREEN) } as Look;

let current: Look = { ...LOOK_DEFAULTS };
/**
 * "Modo chill" (Julián, 27-dic): its own camera and look on top of the usual one, in use while it's on.
 * CHILL is what ships (nothing yet: the same as always); the panel tunes it ("Editar el modo chill").
 */
const CHILL: Partial<Look> = {};
const CHILL_KEY = "sesh-look-chill";
let chillLayer: Partial<Look> = { ...CHILL };
let chillEditing = false;
let merged: Look = current;
const remerge = () => {
  merged = chill.on() ? { ...current, ...chillLayer } : current;
};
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
    const savedChill = JSON.parse(localStorage.getItem(CHILL_KEY) ?? "null") as Partial<Look> | null;
    if (savedChill) {
      chillLayer = {};
      for (const f of LOOK_FIELDS) {
        const v = Number(savedChill[f.key]);
        if (savedChill[f.key] !== undefined && Number.isFinite(v)) chillLayer[f.key] = Math.min(f.max, Math.max(f.min, v));
      }
    }
  } catch {
    // Defaults.
  }
  remerge();
  chill.subscribe(() => {
    remerge();
    listeners.forEach((l) => l());
  });
}
const saveChill = () => {
  try {
    localStorage.setItem(CHILL_KEY, JSON.stringify(chillLayer));
  } catch {
    // Not kept; still applies now.
  }
};

export const look = {
  /** What's in use: the usual look, with the chill one on top while "modo chill" is on. */
  get: (): Look => merged,
  /** The panel is tuning the chill mode's own (it's on while it does). */
  chillEdit: (): boolean => chillEditing,
  setChillEdit(on: boolean): void {
    chillEditing = on;
    if (on) chill.set(true);
    listeners.forEach((l) => l());
  },
  /** The chill mode's own values (only what differs from the usual). */
  chillValues: (): Partial<Look> => chillLayer,
  /** The usual value, under the chill mode's. */
  usual: (key: LookKey): number => current[key],
  /** Back to the usual value in the chill mode. */
  unsetChill(key: LookKey): void {
    const { [key]: _gone, ...rest } = chillLayer;
    void _gone;
    chillLayer = rest;
    saveChill();
    remerge();
    listeners.forEach((l) => l());
  },
  /** The panel is moving something only seen flat out or down in the deep end: show it for a moment, standing still. */
  show(what: "speed" | "deep" | null): void {
    shown = what && { what, until: performance.now() + SHOW_MS };
  },
  showing: (): "speed" | "deep" | null => (shown && performance.now() < shown.until ? shown.what : null),
  set(patch: Partial<Look>): void {
    if (chillEditing) {
      chillLayer = { ...chillLayer, ...patch };
      saveChill();
      remerge();
      listeners.forEach((l) => l());
      return;
    }
    current = { ...current, ...patch };
    remerge();
    try {
      localStorage.setItem(KEY, JSON.stringify(current));
    } catch {
      // Not kept; still applies now.
    }
    listeners.forEach((l) => l());
  },
  reset(): void {
    current = { ...LOOK_DEFAULTS };
    chillLayer = { ...CHILL };
    remerge();
    try {
      localStorage.removeItem(KEY);
      localStorage.removeItem(CHILL_KEY);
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
