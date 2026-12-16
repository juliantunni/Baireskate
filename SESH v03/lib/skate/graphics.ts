/**
 * Graphics quality (the pause menu's "Gráficos"), kept on the device. "Auto" picks by the device (a
 * phone starts at medium, a weak one at low) and steps down by itself if the game runs slow.
 * What each level changes is in render3d/engine3d.ts (applyGraphics).
 */
export type GraphicsChoice = "auto" | "alta" | "media" | "baja";
export type GraphicsLevel = Exclude<GraphicsChoice, "auto">;

export const GRAPHICS: readonly { id: GraphicsChoice; name: string; text: string }[] = [
  { id: "auto", name: "Auto", text: "Elige según tu celu o compu, y baja sola si el juego anda lento." },
  { id: "alta", name: "Alta", text: "Máxima nitidez, sombras finas, bordes suavizados y fondo desenfocado en pausa y clips." },
  { id: "media", name: "Media", text: "Un poco menos nítido y sombras más simples. Para la mayoría de los celus." },
  { id: "baja", name: "Baja", text: "Menos resolución, sin sombras ni suavizado. Para celus que se traban." },
];

/** What each level sets: render resolution (most of the cost), the sun's shadows, the anti-aliasing and the depth of field (pause and clips only) and the blur on the world outside the park while you play. */
export const LEVELS: Record<GraphicsLevel, { maxPixelRatio: number; shadows: number; fxaa: boolean; dof: boolean; outsideBlur: boolean }> = {
  alta: { maxPixelRatio: 1.75, shadows: 2048, fxaa: true, dof: true, outsideBlur: true },
  media: { maxPixelRatio: 1.25, shadows: 1024, fxaa: true, dof: false, outsideBlur: true },
  baja: { maxPixelRatio: 0.8, shadows: 0, fxaa: false, dof: false, outsideBlur: false },
};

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
    if (GRAPHICS.some((g) => g.id === saved)) choice = saved as GraphicsChoice;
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
  /** Auto only: the game ran slow for a while, one level down (for this session). */
  stepDown(): boolean {
    if (choice !== "auto" || autoLevel === "baja") return false;
    autoLevel = autoLevel === "alta" ? "media" : "baja";
    emit();
    return true;
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
