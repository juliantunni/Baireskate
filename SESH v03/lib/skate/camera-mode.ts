/**
 * Which camera the player picked: the low chase cam with the fisheye lens
 * (default), the close one (stronger fisheye) or the high view. Kept in
 * localStorage; the HUD button (it goes round the three) and the renderer
 * both read it.
 */
export type CameraMode = "alta" | "seguir" | "cerca";
/** The button's order. */
const ORDER: CameraMode[] = ["seguir", "cerca", "alta"];

const KEY = "sesh-camera-2";
const listeners = new Set<() => void>();
let mode: CameraMode = "seguir";
if (typeof window !== "undefined") {
  try {
    const saved = window.localStorage.getItem(KEY);
    if (saved === "alta" || saved === "seguir" || saved === "cerca") mode = saved;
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
    cameraMode.set(ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length]!);
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
