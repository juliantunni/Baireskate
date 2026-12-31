/**
 * Which camera a clip is filmed with (Julián 31-dic: asked before it starts, "cámara normal / filmer"): the
 * game's own, or the filmer rolling beside you (render3d/engine3d.ts placeFilmerCamera, the same as /camara's).
 */
const KEY = "sesh-clip-camera";

class ClipCamera {
  private asking = false;
  private filmerOn = false;
  private listeners = new Set<() => void>();

  constructor() {
    if (typeof window !== "undefined") {
      try {
        this.filmerOn = localStorage.getItem(KEY) === "filmer";
      } catch {
        // (no storage: the normal one)
      }
    }
  }
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private changed(): void {
    this.listeners.forEach((l) => l());
  }
  /** The choice is on screen. */
  choosing = (): boolean => this.asking;
  /** Filming with the filmer (the last one picked is the one ready next time). */
  filmer = (): boolean => this.filmerOn;
  ask(): void {
    this.asking = true;
    this.changed();
  }
  cancel(): void {
    this.asking = false;
    this.changed();
  }
  pick(filmer: boolean): void {
    this.asking = false;
    this.filmerOn = filmer;
    try {
      localStorage.setItem(KEY, filmer ? "filmer" : "normal");
    } catch {
      // (it just won't be remembered)
    }
    this.changed();
  }
}

export const clipCamera = new ClipCamera();
