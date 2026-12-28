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

/**
 * The quest's arrow (the engine sets it every frame, with the anchors): where the step to do now is done.
 * On screen: a pin over the spot (`x`, `y`); off it: an arrow at the screen's edge (`x`, `y`) turned
 * `angle` radians from straight up towards it. `dist`: metres to it.
 */
export interface GuidePoint {
  x: number;
  y: number;
  angle: number;
  onScreen: boolean;
  dist: number;
}
export const questGuide: { at: GuidePoint | null } = { at: null };
/** The same, to who to talk to next in the tutorial. */
export const tutorGuide: { at: GuidePoint | null } = { at: null };

/**
 * What a tap at this spot (CSS px, from the game view's top left) touches in
 * the game: the bubble or body of someone you're next to (a talk), another
 * player (a duel). The engine sets it; the gesture zone asks it first, so a tap
 * on someone standing over the zone isn't taken as a push.
 * `self`: a tap (a real one: let go, without dragging) that may be on yourself; two in a row open your menu
 * and then it's true. One alone does nothing: tricks start over the skater all the time (Julián, 28-dic).
 * `now` is when it was touched (the event's own time): on a slow phone it's heard of later.
 * `bubble`: the "!" is over your head, and counts as you.
 */
export const tapTargets: { pick: ((at: { x: number; y: number }, now: number) => boolean) | null; self: ((at: { x: number; y: number }, now: number, inZone: boolean) => boolean) | null; bubble: boolean } = { pick: null, self: null, bubble: false };

/** The menu round your skater (opened by tapping them twice). */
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
