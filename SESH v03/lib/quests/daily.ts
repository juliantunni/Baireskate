import { L } from "../i18n";
import { PILETON_ALTO, PRINCIPIANTE, PRO } from "../skate/maps/villa-luro";
import { GRIND_LINES, SHELLS } from "../skate/world";
import { ALTO_AIR, MANUAL_DIST } from "./achievements-watch";
import { DAILY_POOL, dailyPicks, dailyQuestId, dayNumber, parseDailyQuest } from "./daily-picks";
import { by, slide } from "../skate/device-words";
import { BOX, MANUAL, OLLIE, STAIR_TOP, downTheStairs, inPolygon, onBox } from "./quests";
import type { ObjectiveDef, QuestDef, QuestInput, QuestMarker } from "./types";

/**
 * Diógenes' challenges of the day ("retos del día"): three a day, the same for everyone (daily-picks.ts
 * chooses them and says what each pays; the server pays them once). Each is a one-objective quest, with
 * where it's done for the HUD's arrow.
 */

type Pt = { x: number; y: number };
const centre = (poly: readonly Pt[]): QuestMarker => {
  const x = poly.reduce((a, p) => a + p.x, 0) / poly.length;
  const y = poly.reduce((a, p) => a + p.y, 0) / poly.length;
  return { x, y, r: 0 };
};
/** The middle of the first line whose id passes `is`. */
const lineMid = (is: (id: string) => boolean): QuestMarker | undefined => {
  const l = GRIND_LINES.find((g) => is(g.id));
  return l ? { x: (l.ax + l.bx) / 2, y: (l.ay + l.by) / 2, r: 0 } : undefined;
};
const LENGTH = new Map(GRIND_LINES.map((l) => [l.id, l.length]));

/** A grind on a line: held `secs` seconds, or `cover` of its length in one go (`stall`: stalls only). */
function grindOn(id: string, label: string, on: (line: string) => boolean, how: { secs?: number; cover?: number; stall?: boolean }): ObjectiveDef {
  return {
    id,
    label,
    goal: 1,
    where: lineMid(on),
    update: (input, progress, mem) => {
      if (progress >= 1 || input.kind !== "step") return progress;
      const g = input.s.grind;
      if (!g?.line || !on(g.line) || (how.stall && g.style !== "stall")) {
        mem.line = undefined;
        return 0;
      }
      if (mem.line !== g.line) {
        mem.line = g.line;
        mem.from = g.at ?? 0;
      }
      const covered = Math.abs((g.at ?? 0) - Number(mem.from)) / (LENGTH.get(g.line) ?? Infinity);
      return (how.secs !== undefined && g.time >= how.secs) || (how.cover !== undefined && covered >= how.cover) ? 1 : 0;
    },
  };
}

const once = (id: string, label: string, where: QuestMarker | undefined, done: (input: QuestInput, mem: Record<string, unknown>) => boolean): ObjectiveDef => ({
  id,
  label,
  goal: 1,
  where,
  update: (input, progress, mem) => (progress >= 1 || done(input, mem) ? 1 : 0),
});

const TUBE = SHELLS.find((sh): sh is Extract<(typeof SHELLS)[number], { kind: "pipe" }> => sh.kind === "pipe" && !sh.bridge);
const BOX_MID: QuestMarker = { x: (BOX.x0 + BOX.x1) / 2, y: (BOX.y0 + BOX.y1) / 2, r: 0 };

/** What each challenge asks (ids from daily-picks.ts). */
const CHALLENGES: Readonly<Record<string, { name: string; objective: () => ObjectiveDef }>> = {
  "tres-ollies": {
    name: L("Tres ollies", "Three ollies"),
    objective: () => ({
      id: "o",
      label: L("Caé 3 ollies seguidos sin caerte", "Land 3 ollies in a row without falling"),
      goal: 3,
      resets: true,
      tip: {
        text: L(
          `El ollie: ${by("en la zona derecha, llevá el dedo", "arrastrá con el click izquierdo", "llevá el stick derecho")} para arriba de un tirón. Si te caés, la cuenta vuelve a cero.`,
          `The ollie: ${by("on the right side, flick your finger", "drag with the left mouse button", "push the right stick")} straight up in one go. If you fall, the count goes back to zero.`,
        ),
        moves: [OLLIE],
      },
      update: (input, progress, mem) => {
        if (input.kind !== "event") return progress;
        const { type } = input.e;
        if (type === "pop") mem.up = true;
        if (type === "bail") {
          mem.up = false;
          return 0;
        }
        if (type !== "land" || !mem.up) return progress;
        mem.up = false;
        return progress + 1;
      },
    }),
  },
  "manual-1": {
    name: L("Primer manual", "First manual"),
    objective: () => ({
      ...once("o", L("Aguantá un manual 1 segundo", "Hold a manual for 1 second"), undefined, (input) => input.kind === "step" && (input.s.manual?.time ?? 0) >= 1),
      tip: { text: L(`El manual: rodando, ${slide} para abajo y mantenelo.`, `The manual: while rolling, ${slide} down and hold it.`), moves: [MANUAL] },
    }),
  },
  "dos-distintos": {
    name: L("Dos en uno", "Two in one"),
    objective: () => once("o", L("Un combo con 2 trucos distintos", "A combo with 2 different tricks"), undefined, (input) => input.kind === "bank" && input.combo.multiplier >= 2),
  },
  cuadrada: { name: L("La cuadrada", "The square rail"), objective: () => grindOn("o", L("Grindeá la barra cuadrada de punta a punta", "Grind the square rail end to end"), (l) => l === "barra-cuadrada", { cover: 0.75 }) },
  circular: { name: L("La circular", "The round rail"), objective: () => grindOn("o", L("Grindeá la barra circular de punta a punta", "Grind the round rail end to end"), (l) => l === "barra-circular", { cover: 0.75 }) },
  volcan: { name: L("Arriba del volcán", "On the volcano"), objective: () => grindOn("o", L("Un stall en el borde del volcán", "A stall on the volcano's edge"), (l) => l.startsWith("volcano"), { secs: 0.4, stall: true }) },
  gradas: { name: L("Las gradas", "The steps"), objective: () => grindOn("o", L("Grindeá 2,5 s el borde de las gradas", "Grind the edge of the steps for 2.5 s"), (l) => l.startsWith("gradas-"), { secs: 2.5 }) },
  hubba: { name: L("El hubba", "The hubba"), objective: () => grindOn("o", L("Bajá un hubba de la pirámide entero", "Ride a whole hubba down the pyramid"), (l) => /^hubba-pyramid-(left|right)-down-/.test(l), { cover: 0.75 }) },
  escalera: { name: L("La escalera", "The stairs"), objective: () => once("o", L("Ollie bajando la escalera del piletón alto", "Ollie down the stairs of the high pool"), { x: (STAIR_TOP.x0 + STAIR_TOP.x1) / 2, y: (STAIR_TOP.y0 + STAIR_TOP.y1) / 2, r: 0 }, downTheStairs) },
  "cajon-flip": {
    name: L("Flip al cajón", "Flip on the box"),
    objective: () =>
      once("o", L("Kickflip arriba del cajón, y caé parado", "Kickflip onto the box and land it"), BOX_MID, (input, mem) => {
        if (input.kind !== "event") return false;
        const { e, s } = input;
        if (e.type === "trick" && e.trick.id === "kickflip") mem.flip = true;
        if (e.type === "bail") mem.flip = false;
        if (e.type !== "land") return false;
        const ok = mem.flip === true && onBox(s);
        mem.flip = false;
        return ok;
      }),
  },
  "stalls-paloma": {
    name: L("El bowlsito", "The little bowl"),
    objective: () => ({
      id: "o",
      label: L("Dos stalls distintos en el bowlsito de la Paloma", "Two different stalls in the Pigeon's little bowl"),
      goal: 2,
      where: centre(PRINCIPIANTE),
      update: (input, progress, mem) => {
        if (input.kind !== "event" || input.e.type !== "grindStart" || input.e.style !== "stall") return progress;
        if (!(inPolygon(PRINCIPIANTE, input.s.x, input.s.y) || PRINCIPIANTE.some((p) => Math.hypot(p.x - input.s.x, p.y - input.s.y) < 14))) return progress;
        const seen = (mem.seen as Set<string>) ?? new Set<string>();
        mem.seen = seen;
        seen.add(input.e.name.replace(/^(FS|BS) /, ""));
        return Math.max(progress, Math.min(2, seen.size));
      },
    }),
  },
  "aire-alto": {
    name: L("Volar el alto", "Fly the high one"),
    objective: () =>
      once("o", L("Un aire de más de 1 segundo saliendo del piletón alto", "An air of more than 1 second out of the high pool"), centre(PILETON_ALTO), (input, mem) => {
        if (input.kind !== "step") return false;
        const { s } = input;
        if (s.mode === "air") {
          if (mem.at === undefined) {
            mem.at = s.time;
            mem.alto = inPolygon(PILETON_ALTO, s.x, s.y);
          }
          return false;
        }
        const ok = mem.at !== undefined && s.mode !== "bail" && mem.alto === true && s.time - Number(mem.at) > ALTO_AIR;
        mem.at = undefined;
        return ok;
      }),
  },
  "manual-10": {
    name: L("Manual largo", "Long manual"),
    objective: () =>
      once("o", L("Un manual de 10 metros", "A 10-meter manual"), undefined, (input, mem) => {
        if (input.kind !== "step") return false;
        mem.d = input.s.manual ? Number(mem.d ?? 0) + input.s.speed * input.dt : 0;
        return Number(mem.d) >= MANUAL_DIST / 2;
      }),
  },
  "pro-3000": {
    name: L("El pro", "The pro"),
    objective: () => once("o", L("Un combo de 3.000 adentro del bowl pro", "A 3,000 combo inside the pro bowl"), centre(PRO), (input) => input.kind === "bank" && input.combo.points >= 3000 && inPolygon(PRO, input.s.x, input.s.y)),
  },
  "combo-8000": { name: L("Combo grande", "Big combo"), objective: () => once("o", L("Un combo de 8.000 en cualquier lado", "An 8,000 combo anywhere"), undefined, (input) => input.kind === "bank" && input.combo.points >= 8000) },
  "tunel-1": {
    name: L("El tubo", "The tube"),
    objective: () =>
      once("o", L("Una vuelta completa en el tubo (entrá con nitro)", "A full loop in the tube (go in with nitro)"), TUBE ? { x: (TUBE.ax + TUBE.bx) / 2, y: (TUBE.ay + TUBE.by) / 2, r: 0 } : undefined, (input) => input.kind === "step" && !!input.s.shell?.tube && input.s.shell.upZ < -0.6),
  },
};

const COINS = new Map(DAILY_POOL.map((d) => [d.id, d.coins]));
const cache = new Map<string, QuestDef>();

/** A day's challenge as a quest (null if it isn't one, or that day didn't have it). */
export function dailyQuest(id: string): QuestDef | null {
  const hit = cache.get(id);
  if (hit) return hit;
  const parsed = parseDailyQuest(id);
  const c = parsed && dailyPicks(parsed.day).includes(parsed.challenge) ? CHALLENGES[parsed.challenge] : undefined;
  if (!parsed || !c) return null;
  const coins = COINS.get(parsed.challenge) ?? 0;
  const def: QuestDef = {
    id,
    giver: "diogenes",
    name: L(`Reto del día: ${c.name}`, `Daily challenge: ${c.name}`),
    description: c.objective().label,
    offer: [],
    done: [L("Bien. Mañana, otro. O no.", "Nice. Another one tomorrow. Or not.")],
    rewardText: `$${coins}`,
    daily: true,
    objectives: [c.objective()],
  };
  cache.set(id, def);
  return def;
}

/** Today's three, as quests. */
export function dailyQuests(day = dayNumber()): QuestDef[] {
  return dailyPicks(day)
    .map((c) => dailyQuest(dailyQuestId(day, c)))
    .filter((q): q is QuestDef => q !== null);
}

/** Every challenge id there is (the pool), for checks. */
export const CHALLENGE_IDS = Object.keys(CHALLENGES);
