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

/** A place of the park: where the camera is, and what it looks at (x, y on the floor, z up). */
export interface MenuSpot {
  /** The recorded lines are kept by it (lib/home-lines.ts). */
  id: string;
  /** For the recorder only: the game never shows it. */
  label: string;
  from: { x: number; y: number; z: number };
  to: { x: number; y: number; z: number };
}

/** The places the home shows, one per visit. Framed for a phone and for a wide screen: what matters is in the middle. */
export const MENU_SPOTS: readonly MenuSpot[] = [
  // From the bottom fence along the park, to the entrepiso.
  { id: "entrepiso", label: "Vista al entrepiso", from: { x: 645, y: 515, z: 28 }, to: { x: 860, y: 408, z: 6 } },
  // The cradle, from the pro bowl's rim.
  { id: "cradle", label: "Cradle", from: { x: 400, y: 265, z: 42 }, to: { x: 170, y: 205, z: 5 } },
  // The piletón alto: the pyramid and its hubbas.
  { id: "piramide", label: "Pirámide", from: { x: 735, y: 60, z: 40 }, to: { x: 850, y: 230, z: -5 } },
  // The crail and the intermediate bowls.
  { id: "crail", label: "Crail", from: { x: 560, y: 330, z: 45 }, to: { x: 640, y: 170, z: -5 } },
  // The pro bowl's deep end.
  { id: "honda", label: "Parte honda", from: { x: 270, y: 450, z: 50 }, to: { x: 400, y: 340, z: -25 } },
  // The tube, over the intermediate bowls.
  { id: "tubo", label: "Tubo", from: { x: 700, y: 310, z: 40 }, to: { x: 470, y: 140, z: 0 } },
];
export const MENU_PARK_FOV = 62;
/** Is (x, y) inside the picture from there, side to side, on a screen this wide for its height? (Not whether something's in the way.) */
export function inSpotView(spot: MenuSpot, x: number, y: number, aspect: number): boolean {
  const half = Math.atan(Math.tan((MENU_PARK_FOV * Math.PI) / 360) * aspect);
  const { from, to } = spot;
  const off = Math.atan2(y - from.y, x - from.x) - Math.atan2(to.y - from.y, to.x - from.x);
  return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < half;
}
/** The last place shown on this device. */
const SPOT_KEY = "sesh-menu-spot";

let spot = 0;
let home = false;
let forced: MenuSpot | null = null;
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
  spot: (): MenuSpot => forced ?? MENU_SPOTS[spot]!,
  /** Always this one (the recorder looking at its lines), until it's null. */
  forceSpot(id: string | null): void {
    forced = MENU_SPOTS.find((s) => s.id === id) ?? null;
  },
  /** On the home screen or not (every frame). Each time you get there, another place than the last (the first one, anywhere). */
  setHome(on: boolean): void {
    const arrived = on && !home;
    home = on;
    if (!arrived) return;
    let last = NaN;
    try {
      last = parseInt(localStorage.getItem(SPOT_KEY) ?? "", 10);
    } catch {
      // No storage: any of them.
    }
    spot = Number.isFinite(last) ? (Math.abs(last) + 1) % MENU_SPOTS.length : Math.floor(Math.random() * MENU_SPOTS.length);
    try {
      localStorage.setItem(SPOT_KEY, String(spot));
    } catch {
      // It's picked again the next time.
    }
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

/** Where your character stands in the "rider" menu, and the way they face (the camera's in front). */
export const MENU_RIDER = { x: 700, y: 300, heading: 0, fov: 30 };

// (dev: try other spots from the page)
if (typeof window !== "undefined" && process.env.NODE_ENV === "development") (window as unknown as { __menu?: unknown }).__menu = { spots: MENU_SPOTS, rider: MENU_RIDER, view: menuView };
