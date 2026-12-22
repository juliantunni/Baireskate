/**
 * The park behind the menu, before you ride: "park" shows the place, with someone rolling round it
 * (the choice: log in or skate); "rider" is your character standing there, board under the arm and
 * dressed as in the game, filling the space the menu leaves for them.
 */
export type MenuStage = "park" | "rider";

export interface StageRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

let stage: MenuStage = "park";
let rect: StageRect | null = null;
let ready = false;
const listeners = new Set<() => void>();

export const menuView = {
  stage: (): MenuStage => stage,
  setStage(next: MenuStage): void {
    stage = next;
  },
  /** Where the character goes on screen (CSS px). */
  rect: (): StageRect | null => rect,
  setRect(next: StageRect | null): void {
    rect = next;
  },
  /** The park has been drawn at least once (until then the menu has a plain background). */
  ready: (): boolean => ready,
  drawn(): void {
    if (ready) return;
    ready = true;
    listeners.forEach((l) => l());
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** The oval someone rides behind the "park" menu (world units), on flat ground. */
export const MENU_LAP = { x: 790, y: 465, rx: 95, ry: 26, speed: 62 };
/** Where the "park" camera is, and what it looks at (x, y on the floor, z up). */
export const MENU_PARK = { from: { x: 645, y: 515, z: 28 }, to: { x: 860, y: 408, z: 6 }, fov: 62 };
/** Where your character stands in the "rider" menu, and the way they face (the camera's in front). */
export const MENU_RIDER = { x: 700, y: 300, heading: 0, fov: 30 };

/** Where the lap is at `t` seconds: the spot, the velocity and whether they're pushing. */
export function menuLap(t: number): { x: number; y: number; vx: number; vy: number; heading: number; pushing: boolean } {
  const { x, y, rx, ry, speed } = MENU_LAP;
  const a = (t * speed) / ((rx + ry) / 2);
  const w = speed / ((rx + ry) / 2);
  const vx = -Math.sin(a) * rx * w;
  const vy = Math.cos(a) * ry * w;
  return { x: x + Math.cos(a) * rx, y: y + Math.sin(a) * ry, vx, vy, heading: Math.atan2(vy, vx), pushing: t % 3.4 < 1.15 };
}

// (dev: try other spots from the page)
if (typeof window !== "undefined" && process.env.NODE_ENV === "development") (window as unknown as { __menu?: unknown }).__menu = { lap: MENU_LAP, park: MENU_PARK, rider: MENU_RIDER, view: menuView };
