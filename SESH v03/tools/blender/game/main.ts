/**
 * The game Blender opens to try a park ("Probar en el juego" in SESH Parks): its physics, controls and characters,
 * nothing else, served by the add-on from your own computer (sesh_parks/play.py). It starts again, where you
 * were, whenever the park changes in Blender. Packed by build.py.
 */
import type { ParkPlace, ParkTest } from "@/lib/skate/render3d/park-test";

const PLACE = "sesh-local-place-2";
const POLL_MS = 500;
const el = (id: string) => document.getElementById(id)!;
const say = (text: string) => {
  el("error").textContent = text;
  el("error").hidden = !text;
};
const m = (v: number) => v.toFixed(1).replace(".", ",");

function kept(): ParkPlace | null {
  try {
    return JSON.parse(sessionStorage.getItem(PLACE) ?? "null") as ParkPlace | null;
  } catch {
    return null;
  }
}

let game: ParkTest | null = null;
let version = "";
/** Why this park couldn't be opened: stays up until another one comes. */
let failed = "";

async function watch(): Promise<void> {
  try {
    const now = await (await fetch("version", { cache: "no-store" })).text();
    say(failed);
    if (version && now !== version) {
      if (game) sessionStorage.setItem(PLACE, JSON.stringify(game.place()));
      location.reload();
      return;
    }
    version = now;
  } catch {
    say("Se cortó la conexión con Blender. Si lo cerraste, abrilo y tocá «Probar en el juego» de nuevo.");
  }
  setTimeout(watch, POLL_MS);
}

async function start(): Promise<void> {
  version = await (await fetch("version", { cache: "no-store" })).text();
  // (from here on: a change while it loads, or a park it can't read, starts it again too)
  void watch();
  const text = await (await fetch("park.json", { cache: "no-store" })).text();
  if (!text) throw new Error("Blender todavía no pasó ningún park: tocá «Probar en el juego» en el panel de SESH Parks.");
  const { readPark } = await import("@/lib/skate/maps/park-file");
  const { map, decor } = readPark(text);
  (window as { __seshPark?: string }).__seshPark = text;
  const file = decor ? await fetch("park.glb", { cache: "no-store" }) : null;
  // The map is built as the game's code loads: only now.
  const { runParkTest, RIDERS } = await import("@/lib/skate/render3d/park-test");
  const shown = () => (el("n").textContent = `Personaje ${(game?.place().rider ?? 0) + 1} de ${RIDERS}`);
  game = await runParkTest(
    el("box"),
    file?.ok ? await file.arrayBuffer() : null,
    (s) => {
      el("at").textContent = `X ${m(s.x)} · Y ${m(s.y)} · alto ${m(s.z)} m`;
      el("points").textContent = s.combo ? `${s.combo.base.toLocaleString("es-AR")} × ${s.combo.multiplier}` : "";
      el("combo").textContent = s.combo ? s.combo.names.slice(-4).join(" + ") : "";
      el("trick").className = s.combo?.done ? "done" : "";
      el("nitro").hidden = !s.nitro;
      el("time").textContent = s.time;
      el("pad").textContent = s.pad ? `Joystick: ${s.pad}` : "Joystick: enchufalo y apretá un botón";
      el("keys").hidden = s.pad !== "";
      el("buttons").hidden = s.pad === "";
      shown();
    },
    kept(),
  );
  el("name").textContent = map.name;
  for (const [id, step] of [["prev", -1], ["next", 1]] as const)
    el(id).addEventListener("click", () => {
      game?.rider(step);
      (document.activeElement as HTMLElement | null)?.blur();
    });
  el("time").addEventListener("click", () => {
    game?.time();
    el("time").blur();
  });
}

start().catch((e: Error) => {
  el("name").textContent = "No se pudo abrir el park";
  failed = e.message;
  say(failed);
});
