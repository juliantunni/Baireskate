/**
 * Which camera the player picked: the low chase cam with the fisheye lens
 * (default) or the high view. Kept in localStorage; the HUD button and the
 * renderer both read it.
 */
export type CameraMode = "alta" | "seguir";

const KEY = "sesh-camera-2";
const listeners = new Set<() => void>();
let mode: CameraMode = "seguir";
/** The third one, to try (Julián 31-dic): the filmer rolling beside you (render3d/engine3d.ts placeFilmerCamera), over the low one. */
let filmer = false;
if (typeof window !== "undefined") {
  try {
    const saved = window.localStorage.getItem(KEY);
    if (saved === "alta" || saved === "seguir") mode = saved;
    if (saved === "filmer") filmer = true;
  } catch {
    // Storage blocked: keep the default.
  }
}

export const cameraMode = {
  get(): CameraMode {
    return mode;
  },
  filmer(): boolean {
    return filmer;
  },
  /** What the button shows: the two, or the filmer. */
  shown(): CameraMode | "filmer" {
    return filmer ? "filmer" : mode;
  },
  set(next: CameraMode, asFilmer = false): void {
    if (next === mode && asFilmer === filmer) return;
    mode = next;
    filmer = asFilmer;
    try {
      window.localStorage.setItem(KEY, asFilmer ? "filmer" : next);
    } catch {
      // Not saved; still switches for this session.
    }
    for (const l of listeners) l();
  },
  toggle(): void {
    // low, high, the filmer, and round again
    if (filmer) cameraMode.set("seguir");
    else if (mode === "alta") cameraMode.set("seguir", true);
    else cameraMode.set("alta");
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
