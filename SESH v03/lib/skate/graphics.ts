/**
 * Graphics quality (the pause menu's "Gráficos"), kept on the device. "Auto" picks by the device (a
 * phone starts at medium, a weak one at low) and steps down by itself if the game runs slow.
 * What each level changes is in render3d/engine3d.ts (applyGraphics).
 */
export type GraphicsChoice = "auto" | "ultra" | "alta" | "media" | "baja";
export type GraphicsLevel = Exclude<GraphicsChoice, "auto">;

export const GRAPHICS: readonly { id: GraphicsChoice; name: string; text: string }[] = [
  { id: "auto", name: "Auto", text: "Elige según tu celu o compu, y baja sola si el juego anda lento." },
  { id: "ultra", name: "Ultra", text: "Como alta, pero dibujado a más resolución y achicado: bordes y líneas lisos. Solo compu; pide bastante más a la placa." },
  { id: "alta", name: "Alta", text: "Máxima nitidez, sombras finas, bordes suavizados y fondo desenfocado en pausa y clips." },
  { id: "media", name: "Media", text: "Un poco menos nítido y sombras más simples. Para la mayoría de los celus." },
  { id: "baja", name: "Baja", text: "Menos resolución, sin sombras ni suavizado. Para celus que se traban." },
];

/** What each level sets: render resolution (most of the cost), the sun's shadows, the anti-aliasing and the depth of field (pause and clips only) and the blur on the world outside the park while you play. */
export const LEVELS: Record<GraphicsLevel, { maxPixelRatio: number; minPixelRatio?: number; shadows: number; fxaa: boolean; dof: boolean; outsideBlur: boolean }> = {
  // Supersampled: at least 1.5 pixels drawn per screen pixel (a 1:1 monitor gets 1.5x), shrunk by the browser.
  ultra: { maxPixelRatio: 2.25, minPixelRatio: 1.5, shadows: 2048, fxaa: true, dof: true, outsideBlur: true },
  alta: { maxPixelRatio: 1.75, shadows: 2048, fxaa: true, dof: true, outsideBlur: true },
  media: { maxPixelRatio: 1.25, shadows: 1024, fxaa: true, dof: false, outsideBlur: true },
  baja: { maxPixelRatio: 0.8, shadows: 0, fxaa: false, dof: false, outsideBlur: false },
};

/** The resolution the game draws at for this level on this screen (devicePixelRatio, within the level's bounds). */
export function pixelRatioFor(level: GraphicsLevel): number {
  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  const l = LEVELS[level];
  return Math.min(l.maxPixelRatio, Math.max(l.minPixelRatio ?? 0, dpr));
}
/** How many drawn pixels per screen pixel beyond the screen's own (ultra on a 1:1 monitor: 1.5; else 1). */
export function supersampleFor(level: GraphicsLevel): number {
  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  return Math.max(1, pixelRatioFor(level) / dpr);
}
/** Phones and tablets (a touch screen) don't get "ultra". */
export const isPhone = () => typeof window !== "undefined" && (window.matchMedia?.("(pointer: coarse)").matches ?? false);
/** The choices this device offers. */
export const graphicsChoices = () => GRAPHICS.filter((g) => g.id !== "ultra" || !isPhone());

const KEY = "sesh-graphics";
let choice: GraphicsChoice = "auto";
/** In auto: where it's at now (from the device, then lower if it ran slow this session). */
let autoLevel: GraphicsLevel = "alta";
const listeners = new Set<() => void>();

function guess(): GraphicsLevel {
  if (typeof window === "undefined") return "alta";
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency ?? 8;
  const memory = nav.deviceMemory ?? 8;
  const phone = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  if (memory <= 2 || cores <= 4) return phone ? "baja" : "media";
  return phone ? "media" : "alta";
}

if (typeof window !== "undefined") {
  try {
    const saved = window.localStorage.getItem(KEY);
    if (GRAPHICS.some((g) => g.id === saved) && !(saved === "ultra" && isPhone())) choice = saved as GraphicsChoice;
  } catch {
    // Nothing saved: auto.
  }
  autoLevel = guess();
}

const emit = () => {
  for (const l of listeners) l();
};

export const graphics = {
  choice: (): GraphicsChoice => choice,
  /** The level in use now. */
  level: (): GraphicsLevel => (choice === "auto" ? autoLevel : choice),
  set(next: GraphicsChoice): void {
    choice = next;
    if (next === "auto") autoLevel = guess();
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      // Not saved; still applies now.
    }
    emit();
  },
  /** This session at the lowest level, whatever was picked (the light WebGL fallback: engine3d). */
  forceLow(): void {
    choice = "baja";
    emit();
  },
  /** Auto only: the game ran slow for a while, one level down (for this session). */
  stepDown(): boolean {
    if (choice !== "auto" || autoLevel === "baja") return false;
    autoLevel = autoLevel === "ultra" || autoLevel === "alta" ? "media" : "baja";
    emit();
    return true;
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
