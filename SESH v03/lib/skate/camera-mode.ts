/**
 * Which camera the player picked: the high view (default) or the low chase
 * cam with the fisheye lens. Kept in localStorage; the HUD button and the
 * renderer both read it.
 */
export type CameraMode = "alta" | "seguir";

const KEY = "sesh-camera";
const listeners = new Set<() => void>();
let mode: CameraMode = "alta";
if (typeof window !== "undefined") {
  try {
    const saved = window.localStorage.getItem(KEY);
    if (saved === "alta" || saved === "seguir") mode = saved;
  } catch {
    // Storage blocked: keep the default.
  }
}

export const cameraMode = {
  get(): CameraMode {
    return mode;
  },
  set(next: CameraMode): void {
    if (next === mode) return;
    mode = next;
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      // Not saved; still switches for this session.
    }
    for (const l of listeners) l();
  },
  toggle(): void {
    cameraMode.set(mode === "alta" ? "seguir" : "alta");
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
