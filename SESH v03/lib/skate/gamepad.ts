/**
 * Gamepads (the browser's Gamepad API), on top of the keyboard and the touch
 * sticks, never instead of them: whatever you touch last is what you're using,
 * and you can switch mid-session.
 *
 * - Left stick: the same as the left touch stick (turn, brake, ride out of a
 *   transition). Right stick: the same as the right
 *   touch stick (flicks for tricks, held for manuals, grabs and grinds).
 * - Buttons send the keyboard's codes (Space for a jump, Escape for pause…) as
 *   key events, so every screen that answers the keyboard answers the pad.
 *   Tricks, grabs, grinds and manuals are the right stick's, not buttons.
 * - Outside the game (menus, pause, results) the D-pad or the left stick moves
 *   between buttons, A presses, B goes back.
 * - Dead zones, which axis is which, inverting and swapping the sticks, and
 *   every button are set in the Joystick panel and kept on this device.
 */
import { clamp } from "./math";
import { controls } from "./input";
import { hud } from "./hud-store";
import { FOV, ORBIT_DIST, flyFree, photo } from "./photo";
import { session } from "./session";
import { questAction } from "../quests/action-event";

export type PadAction = "push" | "interact" | "camera" | "recenter" | "pause" | "menu";

/** The buttons (the sticks do the rest: moving with the left one, tricks, grabs, grinds and manuals with the right). */
export const PAD_ACTIONS: readonly { id: PadAction; name: string }[] = [
  { id: "push", name: "Empujar" },
  { id: "interact", name: "Hablar / interactuar" },
  { id: "camera", name: "Cambiar cámara" },
  { id: "recenter", name: "Centrar cámara" },
  { id: "pause", name: "Pausa" },
  { id: "menu", name: "Acciones" },
];

/** The key code each action sends (input.ts and the engine answer them). */
const ACTION_CODE: Record<PadAction, { code: string; key: string }> = {
  push: { code: "PadKick", key: "" },
  interact: { code: "KeyE", key: "e" },
  camera: { code: "KeyV", key: "v" },
  recenter: { code: "KeyR", key: "r" },
  pause: { code: "Escape", key: "Escape" },
  menu: { code: "KeyM", key: "m" },
};

/** Button names on a standard (Xbox-style) layout. */
export const BUTTON_NAMES = ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "Back", "Start", "L3", "R3", "↑", "↓", "←", "→", "Home"];
export const buttonName = (i: number | null) => (i === null ? "—" : (BUTTON_NAMES[i] ?? `Botón ${i}`));

export interface PadSettings {
  /** 0..0.6: how far a stick moves before it counts. */
  deadzoneLeft: number;
  deadzoneRight: number;
  axes: { lx: number; ly: number; rx: number; ry: number };
  invertLeftY: boolean;
  invertRightY: boolean;
  swapSticks: boolean;
  buttons: Record<PadAction, number | null>;
}

export const DEFAULT_PAD: PadSettings = {
  deadzoneLeft: 0.18,
  deadzoneRight: 0.25,
  axes: { lx: 0, ly: 1, rx: 2, ry: 3 },
  invertLeftY: false,
  invertRightY: false,
  swapSticks: false,
  buttons: { push: 7, interact: 1, camera: 4, recenter: 6, pause: 9, menu: 8 },
};

const KEY = "sesh-gamepad";
/** L3: clicking the left stick in (standard layout): photo mode. */
const L3 = 10;
/** R3: clicking the right stick in (standard layout). */
const R3 = 11;
/** A click of R3 this short (ms, the stick not moved) is a tap on the gesture zone. */
const R3_TAP_MS = 260;
/** Menus: a stick pushed this far steps once, then repeats while held. */
const NAV_PUSH = 0.6;
const NAV_FIRST_MS = 380;
const NAV_REPEAT_MS = 140;
/** A trigger counts as pressed past this. */
const PRESS = 0.5;

export interface PadView {
  connected: boolean;
  name: string;
  /** The pad is what you last used (the on-screen sticks step aside). */
  active: boolean;
  /** Bumps on each connect / disconnect, for the "connected" notice. */
  change: { id: number; connected: boolean; name: string } | null;
  settings: PadSettings;
  /** Waiting for a button (or an axis) to assign. */
  capturing: { kind: "button"; action: PadAction } | { kind: "axis"; axis: keyof PadSettings["axes"] } | null;
}

function loadSettings(): PadSettings {
  if (typeof window === "undefined") return DEFAULT_PAD;
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Partial<PadSettings>;
    const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : d);
    const idx = (v: unknown, d: number | null) => (v === null ? null : typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 32 ? v : d);
    const buttons = { ...DEFAULT_PAD.buttons };
    for (const a of PAD_ACTIONS) buttons[a.id] = idx(saved.buttons?.[a.id], DEFAULT_PAD.buttons[a.id]);
    // The old defaults (camera on Back, actions on R3) move to the new ones (camera on LB, actions on Back).
    if (saved.buttons?.camera === 8 && saved.buttons?.menu === 11) {
      buttons.camera = DEFAULT_PAD.buttons.camera;
      buttons.menu = DEFAULT_PAD.buttons.menu;
    }
    const axes = { ...DEFAULT_PAD.axes };
    for (const k of Object.keys(axes) as (keyof typeof axes)[]) axes[k] = idx(saved.axes?.[k], DEFAULT_PAD.axes[k]) ?? DEFAULT_PAD.axes[k];
    return {
      deadzoneLeft: num(saved.deadzoneLeft, DEFAULT_PAD.deadzoneLeft, 0, 0.6),
      deadzoneRight: num(saved.deadzoneRight, DEFAULT_PAD.deadzoneRight, 0, 0.6),
      axes,
      invertLeftY: saved.invertLeftY === true,
      invertRightY: saved.invertRightY === true,
      swapSticks: saved.swapSticks === true,
      buttons,
    };
  } catch {
    return DEFAULT_PAD;
  }
}

/** A stick past its dead zone, rescaled so it still runs 0..1 (round, not square). */
export function applyDeadzone(x: number, y: number, dead: number): { x: number; y: number; m: number } {
  const len = Math.hypot(x, y);
  if (len <= dead || len === 0) return { x: 0, y: 0, m: 0 };
  const m = clamp((len - dead) / (1 - dead), 0, 1);
  return { x: (x / len) * m, y: (y / len) * m, m };
}

class Gamepads {
  private view: PadView = { connected: false, name: "", active: false, change: null, settings: loadSettings(), capturing: null };
  private listeners = new Set<() => void>();
  private captureCb: ((value: number) => void) | null = null;
  private padIndex: number | null = null;
  private running = false;
  private changeId = 0;
  // What the pad was doing last frame.
  private prevButtons: boolean[] = [];
  private prevSticks = false;
  private heldCodes = new Set<string>();
  private leftWritten = false;
  private rightDown = false;
  /** R3 held in (see game), since when, and whether the stick moved meanwhile. */
  private r3Held = false;
  private r3At = 0;
  private r3Moved = false;
  /** Watching with the free camera: the right stick turns it (the engine reads this). */
  private lookX = 0;
  private nav = { dir: "", since: 0, last: 0 };
  /** In the game, moving between the HUD's buttons instead of skating. */
  private hudFocus = false;

  private leaveHud(): void {
    this.hudFocus = false;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    document.documentElement.classList.remove("pad-nav");
  }

  get = (): PadView => this.view;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    this.start();
    return () => this.listeners.delete(listener);
  };
  private set(patch: Partial<PadView>): void {
    this.view = { ...this.view, ...patch };
    for (const l of this.listeners) l();
  }

  /** Right stick x (dead zone applied), for turning the spectator camera. */
  look(): number {
    return this.view.active ? this.lookX : 0;
  }

  setSettings(patch: Partial<PadSettings>): void {
    const settings = { ...this.view.settings, ...patch };
    try {
      window.localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      // Not kept; still applies now.
    }
    this.set({ settings });
  }

  resetSettings(): void {
    this.setSettings(DEFAULT_PAD);
  }

  /** Waits for the next button press and assigns it to the action (taking it off any other action that had it). */
  captureButton(action: PadAction): void {
    this.set({ capturing: { kind: "button", action } });
    this.captureCb = (button) => {
      const buttons = { ...this.view.settings.buttons };
      for (const a of PAD_ACTIONS) if (buttons[a.id] === button) buttons[a.id] = buttons[action];
      buttons[action] = button;
      this.setSettings({ buttons });
    };
  }

  /** Waits for a stick to be pushed and assigns that axis. */
  captureAxis(axis: keyof PadSettings["axes"]): void {
    this.set({ capturing: { kind: "axis", axis } });
    this.captureCb = (index) => {
      const axes = { ...this.view.settings.axes };
      for (const k of Object.keys(axes) as (keyof typeof axes)[]) if (axes[k] === index) axes[k] = axes[axis];
      axes[axis] = index;
      this.setSettings({ axes });
    };
  }

  cancelCapture(): void {
    this.captureCb = null;
    if (this.view.capturing) this.set({ capturing: null });
  }

  /** Starts listening (once, in the browser). */
  start(): void {
    if (this.running || typeof window === "undefined" || typeof navigator === "undefined" || !navigator.getGamepads) return;
    this.running = true;
    window.addEventListener("gamepadconnected", (event) => {
      this.padIndex = event.gamepad.index;
      this.announce(true, event.gamepad.id);
    });
    window.addEventListener("gamepaddisconnected", (event) => {
      if (event.gamepad.index === this.padIndex) this.padIndex = null;
      const still = this.pads();
      if (still.length === 0) {
        this.releaseGame();
        this.announce(false, event.gamepad.id);
      } else {
        this.padIndex = still[0]!.index;
        this.set({ name: cleanName(still[0]!.id) });
      }
    });
    // Back on the keyboard, mouse or a touch: the on-screen controls come back.
    const other = () => {
      if (this.view.active) this.set({ active: false });
    };
    window.addEventListener("keydown", (event) => {
      if (event.isTrusted) other();
    });
    window.addEventListener("pointerdown", other);
    const loop = () => {
      this.poll();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  private pads(): Gamepad[] {
    return [...navigator.getGamepads()].filter((g): g is Gamepad => !!g && g.connected);
  }

  private announce(connected: boolean, id: string): void {
    this.changeId += 1;
    this.prevButtons = [];
    this.set({ connected, name: connected ? cleanName(id) : "", active: connected ? this.view.active : false, change: { id: this.changeId, connected, name: cleanName(id) } });
  }

  private poll(): void {
    const pads = this.pads();
    if (pads.length === 0) {
      // (some browsers only say so when polled)
      if (this.view.connected) {
        this.releaseGame();
        this.announce(false, this.view.name);
      }
      return;
    }
    // The pad you last pressed something on.
    for (const p of pads) if (p.index !== this.padIndex && p.buttons.some((b) => b.pressed)) this.padIndex = p.index;
    const pad = pads.find((p) => p.index === this.padIndex) ?? pads[0]!;
    this.padIndex = pad.index;
    if (!this.view.connected) this.announce(true, pad.id);

    const st = this.view.settings;
    const axis = (i: number) => pad.axes[i] ?? 0;
    let L = { x: axis(st.axes.lx), y: axis(st.axes.ly) * (st.invertLeftY ? -1 : 1) };
    let R = { x: axis(st.axes.rx), y: axis(st.axes.ry) * (st.invertRightY ? -1 : 1) };
    if (st.swapSticks) [L, R] = [R, L];
    const left = applyDeadzone(L.x, L.y, st.deadzoneLeft);
    const right = applyDeadzone(R.x, R.y, st.deadzoneRight);
    const pressed = pad.buttons.map((b) => b.pressed || b.value > PRESS);
    const down = (i: number | null) => i !== null && !!pressed[i];
    const justDown = (i: number | null) => i !== null && !!pressed[i] && !this.prevButtons[i];

    // Something new on the pad (a press, a stick leaving its dead zone) makes it what you're using; only a
    // change counts, so a button or a stick that reads as held all along can't keep it there after you go
    // back to the keyboard.
    const sticks = left.m > 0.15 || right.m > 0.15;
    const used = pressed.some((p, i) => p && !this.prevButtons[i]) || (sticks && !this.prevSticks);
    this.prevSticks = sticks;
    if (used && !this.view.active) this.set({ active: true });

    // Remapping: the next new press (or a stick pushed well over) is the answer.
    if (this.captureCb && this.view.capturing) {
      const cap = this.view.capturing;
      let value: number | null = null;
      if (cap.kind === "button") value = pressed.findIndex((p, i) => p && !this.prevButtons[i]);
      else {
        let best = -1;
        pad.axes.forEach((a, i) => {
          if (Math.abs(a) > 0.7 && (best < 0 || Math.abs(a) > Math.abs(pad.axes[best] ?? 0))) best = i;
        });
        value = best;
      }
      if (value !== null && value >= 0) {
        const cb = this.captureCb;
        this.captureCb = null;
        cb(value);
        this.set({ capturing: null });
      }
      this.prevButtons = pressed;
      return;
    }

    const phase = hud.getSnapshot().phase;
    const inGame = phase === "playing" || phase === "watching" || phase === "graffiti" || phase === "photo";
    // A dialog over the game (how to play…) is a menu too.
    const overlay = typeof document !== "undefined" && !!document.querySelector("[data-pad-menu]");

    if (phase === "photo" && photo.get().kind === "framing") {
      this.hudFocus = false;
      this.photoPad(left, right, justDown, (i) => pad.buttons[i]?.value ?? 0);
    } else if (!inGame || overlay) {
      this.hudFocus = false;
      this.releaseGame();
      this.menu(left, pressed, () => key("keydown", "Escape", "Escape"));
    } else if (this.hudFocus) {
      // Picking a button on the HUD (competitions, duels, Christian's answers…): B (or pause) back to skating.
      const el = document.activeElement;
      const lost = !(el instanceof HTMLElement) || el === document.body || !isVisible(el);
      if (lost && this.nav.dir === "") this.leaveHud();
      else
        this.menu(left, pressed, () => this.leaveHud(), (i) => i === st.buttons.pause);
    } else {
      document.documentElement.classList.remove("pad-nav");
      // D-pad directions no action has: over to the HUD's buttons.
      const mapped = new Set(Object.values(st.buttons));
      const hudDir = phase === "playing" ? ([[12, "up"], [14, "left"], [15, "right"], [13, "down"]] as const).find(([i]) => !mapped.has(i) && justDown(i)) : undefined;
      if (hudDir && hasHudButtons()) {
        this.hudFocus = true;
        this.releaseGame();
        document.documentElement.classList.add("pad-nav");
        moveFocus(hudDir[1]);
      } else this.game(phase, left, right, down, justDown);
    }
    this.prevButtons = pressed;
  }

  // --- Photo mode ---------------------------------------------------------------

  private photoAt = 0;
  /**
   * Framing a photo: the right stick turns the camera (round your skater, or on itself in first
   * person), the left one zooms (up in, down out) and turns it too, slower; A shoots, B or pause
   * leave (the same as the screen's buttons). Filming with the free camera: the left stick moves it, the right one
   * turns it, L2 zooms out and R2 in.
   */
  private photoPad(left: { x: number; y: number; m: number }, right: { x: number; y: number; m: number }, justDown: (i: number | null) => boolean, trigger: (i: number) => number): void {
    const now = performance.now();
    const dt = Math.min(0.05, this.photoAt ? (now - this.photoAt) / 1000 : 0);
    this.photoAt = now;
    const cam = photo.camera;
    const turnX = right.x * 2.4 + left.x * 1.2;
    const turnY = right.y * 1.6;
    if (cam.view === "free") {
      // Filming, the free camera: the left stick moves it, the right one turns it, R2 zooms in and L2 out.
      flyFree(cam, left, right, trigger(7) - trigger(6), dt);
    } else if (cam.view === "orbit") {
      cam.yaw += turnX * dt;
      cam.pitch = Math.min(1.45, Math.max(-0.15, cam.pitch + turnY * dt));
      if (left.y) cam.dist = Math.min(ORBIT_DIST.max, Math.max(ORBIT_DIST.min, cam.dist * Math.exp(left.y * 1.5 * dt)));
    } else {
      const k = cam.fov / FOV.base;
      cam.lookYaw -= turnX * k * dt;
      cam.lookPitch = Math.min(1.3, Math.max(-1.3, cam.lookPitch + turnY * k * dt));
      if (left.y) cam.fov = Math.min(FOV.max, Math.max(FOV.min, cam.fov * Math.exp(left.y * 1.2 * dt)));
    }
    const st = this.view.settings;
    if (justDown(0)) document.querySelector<HTMLButtonElement>('[aria-label="Sacar la foto"]')?.click();
    else if (justDown(1) || justDown(st.buttons.pause)) key("keydown", "Escape", "Escape");
  }

  // --- In the game ------------------------------------------------------------

  private game(phase: string, left: { x: number; y: number; m: number }, right: { x: number; y: number; m: number }, down: (i: number | null) => boolean, justDown: (i: number | null) => boolean): void {
    const st = this.view.settings;
    // Left stick: the left touch stick (also flies the spectator camera).
    if (left.m > 0) {
      controls.setStick(left.x, left.y);
      this.leftWritten = true;
    } else if (this.leftWritten) {
      controls.setStick(0, 0);
      this.leftWritten = false;
    }
    this.lookX = right.x;

    if (phase === "watching") {
      // A / RB: next player; pause: back to the menu.
      if (justDown(0) || justDown(5)) key("keydown", "Tab", "Tab");
      if (justDown(st.buttons.pause) || justDown(1)) key("keydown", "Escape", "Escape");
      return;
    }
    if (phase === "graffiti" || phase === "photo") {
      if (justDown(st.buttons.pause) || justDown(st.buttons.interact)) key("keydown", "Escape", "Escape");
      return;
    }

    // L3 (clicking the left stick in): photo mode, unless it's been given another action.
    if (phase === "playing" && !Object.values(st.buttons).includes(L3) && justDown(L3)) {
      session.photo();
      questAction("photo");
      return;
    }
    // Right stick: the right touch stick (pressed while pushed past the dead zone; let go back inside it).
    // R3 (clicking it in) is a finger on the gesture zone that doesn't slide: a quick click is a tap
    // (push, catch a rail), held it's the stick pressed and held still (lock onto a coping: a Rock and
    // Roll, a Blunt, a Disaster), and the stick can still swing while it's held.
    const RELEASE = 0.12;
    const r3Free = !Object.values(st.buttons).includes(R3);
    const r3 = r3Free && down(R3);
    if (r3 && !this.r3Held) {
      this.r3Held = true;
      this.r3At = performance.now();
      this.r3Moved = false;
      if (!this.rightDown) {
        controls.flickBegin();
        this.rightDown = true;
      }
    }
    if (!this.rightDown && right.m > 0) {
      controls.flickBegin();
      this.rightDown = true;
    }
    if (this.rightDown) {
      if (right.m >= RELEASE) {
        this.r3Moved = true;
        controls.flickMove(right.x, right.y);
      } else if (this.r3Held) controls.flickMove(0, 0);
      if (right.m < RELEASE && !r3) {
        controls.flickEnd();
        this.rightDown = false;
      }
    }
    if (!r3 && this.r3Held) {
      this.r3Held = false;
      if (!this.r3Moved && performance.now() - this.r3At <= R3_TAP_MS) controls.tap();
    }

    // On foot, A jumps (Space); on the board it does nothing.
    const footJump = !!hud.getSnapshot().onFoot && down(0);
    if (footJump && !this.heldCodes.has("Space")) {
      this.heldCodes.add("Space");
      key("keydown", "Space", " ");
    } else if (!footJump && this.heldCodes.has("Space")) {
      this.heldCodes.delete("Space");
      key("keyup", "Space", " ");
    }

    // Buttons: their key codes, pressed and let go.
    for (const a of PAD_ACTIONS) {
      const { code, key: k } = ACTION_CODE[a.id];
      const b = st.buttons[a.id];
      if (down(b)) {
        if (!this.heldCodes.has(code)) {
          this.heldCodes.add(code);
          key("keydown", code, k);
        }
      } else if (this.heldCodes.has(code)) {
        this.heldCodes.delete(code);
        key("keyup", code, k);
      }
    }
  }

  /** Lets go of everything the pad holds in the game (leaving it, or unplugged). */
  private releaseGame(): void {
    if (this.leftWritten) controls.setStick(0, 0);
    this.leftWritten = false;
    if (this.rightDown) controls.flickEnd();
    this.rightDown = false;
    this.r3Held = false;
    this.lookX = 0;
    for (const code of this.heldCodes) key("keyup", code, "");
    this.heldCodes.clear();
  }

  // --- Menus ------------------------------------------------------------------

  private menu(left: { x: number; y: number }, pressed: boolean[], back: () => void, alsoBack: (i: number) => boolean = (i) => i === 9): void {
    const was = (i: number) => !!this.prevButtons[i];
    const now = performance.now();
    let dir = "";
    if (pressed[12] || left.y < -NAV_PUSH) dir = "up";
    else if (pressed[13] || left.y > NAV_PUSH) dir = "down";
    else if (pressed[14] || left.x < -NAV_PUSH) dir = "left";
    else if (pressed[15] || left.x > NAV_PUSH) dir = "right";
    if (dir && (dir !== this.nav.dir || (now - this.nav.since > NAV_FIRST_MS && now - this.nav.last > NAV_REPEAT_MS))) {
      if (dir !== this.nav.dir) this.nav.since = now;
      this.nav.last = now;
      moveFocus(dir as "up" | "down" | "left" | "right");
    }
    this.nav.dir = dir;

    if (pressed.some((p, i) => p && !was(i)) || dir) document.documentElement.classList.add("pad-nav");
    // A: press what's focused (focusing the first button if nothing is).
    if (pressed[0] && !was(0)) {
      const el = document.activeElement;
      if (el instanceof HTMLElement && el !== document.body && isVisible(el)) {
        if (!(el instanceof HTMLInputElement && el.type === "range")) el.click();
      } else moveFocus("down");
    }
    // B (or Start): back.
    const backNow = pressed.some((p, i) => p && !was(i) && (i === 1 || alsoBack(i)));
    if (backNow) back();
  }
}

/** Something to press on the HUD right now. */
function hasHudButtons(): boolean {
  return [...document.querySelectorAll<HTMLElement>(FOCUSABLE)].some(isVisible);
}

function cleanName(id: string): string {
  // "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)" → "Xbox Wireless Controller"
  return id.replace(/\s*\(.*\)\s*$/, "").replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, "").trim() || "Joystick";
}

function key(type: "keydown" | "keyup", code: string, k: string): void {
  window.dispatchEvent(new KeyboardEvent(type, { code, key: k, bubbles: true }));
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

function isVisible(el: HTMLElement): boolean {
  if (el.closest("[inert],[aria-hidden='true']")) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
}

/** The topmost layer to move in: the last open dialog, else the page. */
function scope(): ParentNode {
  const dialogs = [...document.querySelectorAll<HTMLElement>("[role=dialog],[data-pad-menu]")].filter(isVisible);
  return dialogs[dialogs.length - 1] ?? document;
}

/** Moves focus to the nearest control that way (on screen), or the first one. */
function moveFocus(dir: "up" | "down" | "left" | "right"): void {
  const items = [...scope().querySelectorAll<HTMLElement>(FOCUSABLE)].filter(isVisible);
  if (items.length === 0) return;
  const cur = document.activeElement instanceof HTMLElement && items.includes(document.activeElement) ? document.activeElement : null;
  // A slider: left / right change it.
  if (cur instanceof HTMLInputElement && cur.type === "range" && (dir === "left" || dir === "right")) {
    if (dir === "left") cur.stepDown();
    else cur.stepUp();
    cur.dispatchEvent(new Event("input", { bubbles: true }));
    cur.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  if (!cur) {
    focus(items[0]!);
    return;
  }
  const c = cur.getBoundingClientRect();
  const cx = c.left + c.width / 2;
  const cy = c.top + c.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of items) {
    if (el === cur) continue;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const dx = x - cx;
    const dy = y - cy;
    const along = dir === "up" ? -dy : dir === "down" ? dy : dir === "left" ? -dx : dx;
    const across = dir === "up" || dir === "down" ? Math.abs(dx) : Math.abs(dy);
    if (along <= 4) continue;
    const score = along + across * 2.5;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  // Nothing further that way: up / down wrap round, left / right go to the previous / next one.
  if (!best) {
    const i = items.indexOf(cur);
    if (dir === "down") best = items[0]!;
    else if (dir === "up") best = items[items.length - 1]!;
    else if (dir === "right") best = items[(i + 1) % items.length]!;
    else best = items[(i - 1 + items.length) % items.length]!;
  }
  focus(best);
}

function focus(el: HTMLElement): void {
  el.focus({ preventScroll: false });
  el.scrollIntoView({ block: "nearest" });
}

export const gamepad = new Gamepads();
