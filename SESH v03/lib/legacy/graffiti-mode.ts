import { BRUSHES, COLORS } from "./unlocks";

/**
 * Graffiti mode's settings, shared by the panel (React) and the painter (3D):
 * what a drag does (paint, erase or move the camera), the colour and the brush.
 */
export type GraffitiAction = "paint" | "erase" | "move";

export interface GraffitiSettings {
  action: GraffitiAction;
  color: string;
  brush: string;
}

type Command = "undo" | "clearView";

class GraffitiMode {
  private settings: GraffitiSettings = { action: "paint", color: COLORS[0]?.hex ?? "#141418", brush: BRUSHES[0]?.id ?? "marker-fine" };
  private listeners = new Set<() => void>();
  private commandListeners = new Set<(command: Command) => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): GraffitiSettings => this.settings;

  set(patch: Partial<GraffitiSettings>): void {
    this.settings = { ...this.settings, ...patch };
    this.listeners.forEach((l) => l());
  }

  brush(): (typeof BRUSHES)[number] {
    return BRUSHES.find((b) => b.id === this.settings.brush) ?? BRUSHES[0]!;
  }

  /** Buttons in the panel: undo the last stroke, clean what's in view. */
  command(command: Command): void {
    this.commandListeners.forEach((l) => l(command));
  }
  onCommand(listener: (command: Command) => void): () => void {
    this.commandListeners.add(listener);
    return () => this.commandListeners.delete(listener);
  }
}

export const graffitiMode = new GraffitiMode();
