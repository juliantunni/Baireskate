/**
 * Where things are on screen (CSS px), for HTML that follows them: the skater
 * (the menu round them), the NPCs. The engine sets them every frame; readers
 * move their elements directly (no React render per frame).
 */
export interface ScreenPoint {
  x: number;
  y: number;
  /** px per world unit at that depth */
  scale: number;
}

class Anchors {
  private points = new Map<string, ScreenPoint | null>();
  private listeners = new Set<() => void>();

  set(id: string, p: ScreenPoint | null): void {
    this.points.set(id, p);
  }

  get(id: string): ScreenPoint | null {
    return this.points.get(id) ?? null;
  }

  /** Called by the engine after a frame's points are in. */
  flush(): void {
    for (const l of this.listeners) l();
  }

  /** Every frame while subscribed. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get watched(): boolean {
    return this.listeners.size > 0;
  }
}

export const anchors = new Anchors();

/** The menu round your skater (opened by tapping them). */
class RadialMenu {
  private open = false;
  private listeners = new Set<() => void>();
  get = (): boolean => this.open;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  set(open: boolean): void {
    if (open === this.open) return;
    this.open = open;
    for (const l of this.listeners) l();
  }
  toggle(): void {
    this.set(!this.open);
  }
}

export const radialMenu = new RadialMenu();
