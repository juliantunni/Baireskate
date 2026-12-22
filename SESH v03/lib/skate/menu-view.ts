/**
 * The park behind the menu, before you ride: "park" shows the place, empty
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
let failed: "webgl" | "other" | null = null;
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
  /** Why the park couldn't be put up (null: it's coming, or it's there). */
  failed: (): "webgl" | "other" | null => failed,
  fail(why: "webgl" | "other"): void {
    failed = why;
    listeners.forEach((l) => l());
  },
  /** The park has been drawn at least once (until then: a plain background and the loading sign, park-loading.tsx). */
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

/** Where the "park" camera is, and what it looks at (x, y on the floor, z up). */
export const MENU_PARK = { from: { x: 645, y: 515, z: 28 }, to: { x: 860, y: 408, z: 6 }, fov: 62 };
/** Where your character stands in the "rider" menu, and the way they face (the camera's in front). */
export const MENU_RIDER = { x: 700, y: 300, heading: 0, fov: 30 };

// (dev: try other spots from the page)
if (typeof window !== "undefined" && process.env.NODE_ENV === "development") (window as unknown as { __menu?: unknown }).__menu = { park: MENU_PARK, rider: MENU_RIDER, view: menuView };
