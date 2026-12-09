// Drives lib/skate/gamepad.ts with a fake pad and checks what the game gets.
const events: string[] = [];
const listeners: Record<string, ((e: any) => void)[]> = {};
let frame: (() => void) | null = null;
const pad = { id: "Xbox Wireless Controller (STANDARD GAMEPAD)", index: 0, connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
const g = globalThis as any;
g.window = { addEventListener: (t: string, f: any) => (listeners[t] ??= []).push(f), dispatchEvent: (e: any) => { events.push(`${e.type}:${e.code}`); for (const f of listeners[e.type] ?? []) f(e); return true; }, localStorage: { getItem: () => null, setItem: () => {} }, matchMedia: () => ({ matches: false }) };
Object.defineProperty(g, "navigator", { value: { getGamepads: () => [pad] }, configurable: true });
g.document = { querySelector: () => null, querySelectorAll: () => [], documentElement: { classList: { add() {}, remove() {} } }, activeElement: null, body: {} };
g.requestAnimationFrame = (f: () => void) => { frame = f; return 1; };
g.KeyboardEvent = class { type: string; code: string; key: string; isTrusted = false; constructor(t: string, o: any) { this.type = t; this.code = o.code; this.key = o.key; } };
g.performance ??= { now: () => Date.now() };

const { gamepad } = await import("../lib/skate/gamepad.ts");
const { controls } = await import("../lib/skate/input.ts");
const { hud } = await import("../lib/skate/hud-store.ts");
// The engine's job: pass key codes to the controls.
(listeners.keydown ??= []).push((e) => controls.keyDown(e.code));
(listeners.keyup ??= []).push((e) => controls.keyUp(e.code));
hud.reset("playing");
console.log("phase", hud.getSnapshot().phase);
gamepad.start();
const step = (n = 1) => { for (let i = 0; i < n; i++) { frame?.(); controls.tick(1 / 60); } };
let ok = true;
const check = (name: string, cond: boolean) => { console.log(cond ? "ok " : "FAIL", name); if (!cond) ok = false; };

step();
check("connected", gamepad.get().connected && gamepad.get().name === "Xbox Wireless Controller");
// Left stick right: steering.
pad.axes[0] = 0.9; step();
check("left stick steers", controls.steer() > 0.5);
pad.axes[0] = 0.05; step();
check("dead zone", controls.steer() === 0);
// Right stick up and let go: ollie.
pad.axes[3] = -1; step(3); pad.axes[3] = 0; step();
check("right stick up = ollie", controls.takeTrick() === "ollie");
// Down then up: still a flick.
pad.axes[3] = 1; step(2); pad.axes[3] = -1; step(2); pad.axes[3] = 0; step();
check("down-up flick", controls.takeTrick() === "ollie");
// Up-left: kickflip.
pad.axes[2] = -0.75; pad.axes[3] = -0.75; step(2); pad.axes[2] = 0; pad.axes[3] = 0; step();
check("up-left = kickflip", controls.takeTrick() === "kickflip");
// A: Space.
events.length = 0; pad.buttons[0]!.pressed = true; step(3); pad.buttons[0]!.pressed = false; step();
check("A sends Space once", events.filter((e) => e === "keydown:Space").length === 1 && events.includes("keyup:Space"));
check("A = ollie", controls.takeTrick() === "ollie");
// X: a push.
pad.buttons[2]!.pressed = true; step(); pad.buttons[2]!.pressed = false; step();
check("X pushes", controls.takeKick());
// RB held: grind.
pad.buttons[5]!.pressed = true; step();
check("RB holds grind", controls.grindHeld());
pad.buttons[5]!.pressed = false; step();
check("RB let go", !controls.grindHeld());
// LT (analog) held: manual, leaning with the left stick.
pad.buttons[6]!.value = 0.8; pad.axes[1] = -0.8; step();
const m = controls.manual();
check("LT manual + lean", m !== null && !m.nose && m.lean > 0.3);
pad.buttons[6]!.value = 0; pad.axes[1] = 0; step();
check("LT let go", controls.manual() === null);
// Right stick held right: a grab.
pad.axes[2] = 1; step(20);
check("held right = grab", controls.grab() === "R");
pad.axes[2] = 0; step();
check("no trick from a grab", controls.takeTrick() === null);
// Start: Escape.
events.length = 0; pad.buttons[9]!.pressed = true; step(); pad.buttons[9]!.pressed = false; step();
check("Start = Escape", events.includes("keydown:Escape"));
// Back on the keyboard with a button still reading as held: the pad stops being the active device.
pad.buttons[16]!.pressed = true; step();
check("pad active", gamepad.get().active);
for (const f of listeners.keydown ?? []) f({ type: "keydown", code: "KeyW", isTrusted: true });
step(5);
check("keyboard takes over", !gamepad.get().active);
pad.buttons[16]!.pressed = false; step();
// Remap A to jump → B.
gamepad.captureButton("jump"); pad.buttons[1]!.pressed = true; step(); pad.buttons[1]!.pressed = false; step();
check("remap jump to B", gamepad.get().settings.buttons.jump === 1 && gamepad.get().settings.buttons.interact === 0);
// Unplugged mid-grind: lets go.
pad.buttons[1]!.pressed = false; pad.buttons[5]!.pressed = true; step();
pad.connected = false; step();
check("disconnect", !gamepad.get().connected && !controls.grindHeld());
console.log(ok ? "all passed" : "FAILED");
