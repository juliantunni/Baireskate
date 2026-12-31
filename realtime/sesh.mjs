/**
 * The SESH (Julián 30-dic): the park's event, Wednesdays 19 h and Saturdays 15 h (Buenos Aires). PHASES phases: in each one everyone
 * in the park has a turn of TURN_MS to land the best combo they can, in a random order (nobody's asked: when it's your turn, you ride).
 * Each turn has a COUNTDOWN_MS countdown, at its end the rider is sent to the start of the run (the game knows where) and held there for
 * another of READY_MS, and then their TURN_MS start. Once everyone's
 * had theirs, a "pausa de deshidratación" of PAUSE_MS with the ranking; after the last phase the sesh ends with it. A turn's score is
 * its best combo (checked as a duel's); the ranking keeps each one's best of the whole sesh.
 *
 * A scheduled one opens at its time and waits for a host to give the start, so people can get in (Julián 30-dic); with no host around it
 * starts by itself after WAIT_MS, once there are MIN_PLAYERS. SESH_MS after the start of the turns, it ends with the phase it's in. Whoever can't ride now (in a duel or a competition, the tab in the background, only watching) is passed over.
 *
 * What happens goes out as "feed" lines (the game's one sign, top middle), and a host (a moderator, signed in at the game's /admin: the
 * game's server vouches for their token) can add their own lines, and start or end a sesh by hand. Neither bots nor hosts take part. The server
 * owns it all: who's next, the clock, the scores.
 *
 * Messages, all { t: "sesh", op }:
 *   to everyone  state { on, id, phase (0: waiting for the start), phases, turn: { id, name, left } | null, countdown: { id, name, in, ready } | null (`ready`: the second one),
 *                        pause: { left } | null, rank: [{ tag, name, best }], host } (ms from now)
 *                feed { kind: "auto" | "host", name?, text }
 *                end { id, rank }
 *   to one       nohost,
 *                podium { id, at, place, top } (its first three, and whoever takes the picture if none of them is left: place 0)
 *   from players combo { names, base, multiplier }, start / stop / say { text } (hosts, with `token`)
 */
import { checkCombo } from "./duel.mjs";

/** Same as the game's SESH_TIMES (SESH v03/lib/weekly.ts). */
export const SESH_TIMES = [
  { weekday: 3, hour: 19 },
  { weekday: 6, hour: 15 },
];
export const SESH_MS = 30 * 60_000;
export const TURN_MS = 20_000;
export const COUNTDOWN_MS = 5000;
/** Then, already at the start of the run and held there. */
export const READY_MS = 4000;
export const PHASES = 3;
export const PAUSE_MS = 10_000;
/** From the start's line to the first countdown. */
export const OPEN_MS = 5000;
/** A scheduled sesh waits this long for its host. */
export const WAIT_MS = 10 * 60_000;
/** What starts with no host needs this many. */
export const MIN_PLAYERS = 2;
/** A combo landed just after the bell still counts (its last trick was in time). */
export const LATE_MS = 2000;
/** Finished seshes whose podium is kept, for the game's server to check a photo of it. */
const KEPT = 5;
const AR_OFFSET_MS = 3 * 3_600_000;
const DAY_MS = 86_400_000;
const HOST_MAX = 160;

/** The scheduled sesh going on at `now` (its start, ms), or null. */
export function scheduledAt(now, times = SESH_TIMES) {
  const local = now - AR_OFFSET_MS;
  const today = Math.floor(local / DAY_MS) * DAY_MS;
  for (const back of [0, 1]) {
    const day = today - back * DAY_MS;
    const weekday = new Date(day).getUTCDay();
    for (const t of times) {
      if (t.weekday !== weekday) continue;
      const at = day + t.hour * 3_600_000 + (t.minute ?? 0) * 60_000 + AR_OFFSET_MS;
      if (now >= at && now < at + SESH_MS) return at;
    }
  }
  return null;
}

const fmt = (n) => Math.round(n).toLocaleString("es-AR");

/**
 * @param {{ players: Map<string, any>, send: (ws: any, msg: object) => void, broadcast: (msg: object) => void, now?: () => number,
 *   random?: () => number, otherBusy?: (id: string) => boolean, verifyHost?: (token: string) => Promise<string | null>,
 *   clean?: (text: string) => string, canRide?: (p: any) => boolean, look?: (p: any) => object }} io
 */
export function createSesh(io, timing = {}) {
  const now = io.now ?? Date.now;
  const random = io.random ?? Math.random;
  const LENGTH = timing.seshMs ?? SESH_MS;
  const TURN = timing.turnMs ?? TURN_MS;
  const COUNT = timing.countdownMs ?? COUNTDOWN_MS;
  const READY = timing.readyMs ?? READY_MS;
  const PAUSE = timing.pauseMs ?? PAUSE_MS;
  const WAIT = timing.waitMs ?? WAIT_MS;
  const OPEN = timing.openMs ?? OPEN_MS;
  const LATE = timing.lateMs ?? LATE_MS;
  const auto = timing.auto ?? true;

  /** @type {null | { id: string, startAt: number, endAt: number, byHand: boolean, phase: number, last: string, lastTag: string, best: Map<string, { name: string, best: number, look: object }>, done: Set<string>, turn: null | { id: string, tag: string, name: string, startAt: number, endAt: number, best: number, look: object }, countdown: null | { id: string, tag: string, name: string, at: number, ready: boolean }, pause: null | { until: number } }} */
  let s = null;
  /** The last finished ones' podiums, by id. */
  const podiums = new Map();
  /** The scheduled slots already run (their start), so ending one by hand doesn't start it again. */
  const ran = new Set();
  /** Hosts' tokens already vouched for, with their name. */
  const hosts = new Map();
  let host = null;

  const tell = (id, msg) => {
    const p = io.players.get(id);
    if (p) io.send(p.ws, { t: "sesh", ...msg });
  };
  const everyone = (msg) => io.broadcast({ t: "sesh", ...msg });
  const feed = (text, kind = "auto", name) => everyone({ op: "feed", kind, text, ...(name ? { name } : {}) });
  const rank = () =>
    [...(s?.best.entries() ?? [])]
      .filter(([, r]) => r.best > 0)
      .sort((a, b) => b[1].best - a[1].best)
      .map(([tag, r]) => ({ tag, name: r.name, best: r.best }));
  // Times go out as "in so many ms" (the clients' clocks aren't the server's).
  const stateMsg = () => {
    if (!s) return { op: "state", on: false };
    const t = now();
    return {
      op: "state",
      on: true,
      id: s.id,
      phase: s.phase,
      phases: PHASES,
      turn: s.turn ? { id: s.turn.id, name: s.turn.name, left: s.turn.endAt - t } : null,
      countdown: s.countdown ? { id: s.countdown.id, name: s.countdown.name, in: s.countdown.at - t, ready: s.countdown.ready } : null,
      pause: s.pause ? { left: s.pause.until - t } : null,
      rank: rank(),
      host,
    };
  };
  const push = () => everyone(stateMsg());

  const riders = () => [...io.players.values()].filter((p) => !p.bot && !p.seshHost && !io.otherBusy?.(p.id) && (io.canRide?.(p) ?? true));

  /** Who rides next: anyone who hasn't this phase (null: everyone who can has). */
  function candidate() {
    const left = riders().filter((p) => !s.done.has(p.tag));
    // (the last of a phase doesn't open the next one, unless there's no one else)
    const others = left.filter((p) => p.tag !== s.lastTag);
    const pool = others.length ? others : left;
    return pool[Math.floor(random() * pool.length)] ?? null;
  }

  const RULES = `¡Arranca la SESH! ${PHASES} fases, ${Math.round(TURN / 1000)} segundos por turno: gana el mejor combo.`;
  const WAITING = "¡Se viene la SESH! Quedate en el park, arranca en unos minutos.";

  /** A host gives the start: of the one that's waiting, or of a new one. */
  function start(slot = null) {
    if (s?.phase === 0 && !s.byHand && slot === null) {
      s.byHand = true;
      s.startAt = now();
      feed(RULES);
      return push();
    }
    if (s) return;
    const t = now();
    const id = `sesh-${t.toString(36)}-${Math.floor(random() * 46656).toString(36)}`;
    s = { id, startAt: t, endAt: (slot ?? t) + LENGTH, byHand: slot === null, phase: 0, last: "", lastTag: "", best: new Map(), done: new Set(), turn: null, countdown: null, pause: null };
    if (slot !== null) ran.add(slot);
    feed(slot === null ? RULES : WAITING);
    push();
  }

  function endTurn() {
    if (!s?.turn) return;
    const t = s.turn;
    s.turn = null;
    s.done.add(t.tag);
    s.lastTag = t.tag;
    const had = s.best.get(t.tag);
    if (t.best > 0 && (!had || t.best > had.best)) s.best.set(t.tag, { name: t.name, best: t.best, look: t.look });
    s.last = t.best > 0 ? `${t.name} hizo ${fmt(t.best)} puntos.` : `${t.name} no cayó ningún combo.`;
  }

  function stop() {
    if (!s) return;
    if (s.turn) endTurn();
    const all = rank();
    const { id, best } = s;
    const at = now();
    s = null;
    push();
    everyone({ op: "end", id, rank: all });
    if (!all.length) return feed("Terminó la SESH. Nadie cayó un combo esta vez.");
    const top = all.slice(0, 3).map((r, i) => ({ place: i + 1, ...r, ...best.get(r.tag).look }));
    // The picture: each of the three gets theirs; with none of them here any more, someone else's game takes it for /admin.
    const present = [...io.players.values()].filter((p) => !p.bot);
    const theirs = present.filter((p) => top.some((r) => r.tag === p.tag));
    const takers = theirs.length ? theirs : present.slice(0, 1);
    podiums.set(id, { id, at, top, takers: takers.map((p) => p.tag) });
    if (podiums.size > KEPT) podiums.delete(podiums.keys().next().value);
    for (const p of takers) tell(p.id, { op: "podium", id, at, place: top.find((r) => r.tag === p.tag)?.place ?? 0, top });
  }

  function nextPhase() {
    s.phase += 1;
    s.done.clear();
    s.last = s.phase === 1 ? "" : `Fase ${s.phase} de ${PHASES}.`;
    push();
  }

  function tick() {
    const t = now();
    if (!s && auto) {
      const slot = scheduledAt(t);
      if (slot !== null && !ran.has(slot)) start(slot);
    }
    if (!s) return;
    if (s.phase === 0) {
      if (t >= s.endAt) return stop();
      if (t < s.startAt + (s.byHand ? OPEN : WAIT) || riders().length < (s.byHand ? 1 : MIN_PLAYERS)) return;
      s.endAt = t + LENGTH;
      nextPhase();
    }
    if (s.pause) {
      if (t < s.pause.until) return;
      s.pause = null;
      nextPhase();
    }
    // (gone, or it's a host's: the next one)
    if (s.countdown && (!io.players.has(s.countdown.id) || io.players.get(s.countdown.id).seshHost)) {
      s.done.add(s.countdown.tag);
      s.countdown = null;
      push();
    }
    if (s.turn && (t >= s.turn.endAt + LATE || !io.players.has(s.turn.id))) {
      endTurn();
      push();
    }
    if (s.countdown && !s.countdown.ready && t >= s.countdown.at) {
      s.countdown = { ...s.countdown, at: t + READY, ready: true };
      push();
    }
    if (s.countdown && t >= s.countdown.at) {
      const c = s.countdown;
      const p = io.players.get(c.id);
      s.countdown = null;
      s.turn = { id: c.id, tag: c.tag, name: p.name, startAt: t, endAt: t + TURN, best: 0, look: io.look?.(p) ?? {} };
      push();
    }
    if (s.turn || s.countdown) return;
    const p = candidate();
    if (p) {
      s.countdown = { id: p.id, tag: p.tag, name: p.name, at: t + COUNT, ready: false };
      feed(s.last ? `${s.last} Sigue ${p.name}.` : `Empieza ${p.name}.`);
      s.last = "";
      push();
    } else if (s.done.size > 0) {
      // Everyone's had their go: the ranking, and the next phase (or that was the last one).
      if (s.phase >= PHASES || t >= s.endAt) return stop();
      s.pause = { until: t + PAUSE };
      push();
    } else if (t >= s.endAt) stop();
  }

  async function asHost(p, token) {
    if (typeof token !== "string" || token.length < 10 || token.length > 300) return null;
    if (!hosts.has(token)) {
      const name = io.verifyHost ? await io.verifyHost(token) : null;
      if (!name) return null;
      hosts.set(token, name);
      if (hosts.size > 50) hosts.delete(hosts.keys().next().value);
    }
    return hosts.get(token) ?? null;
  }

  return {
    tick,
    start: () => start(null),
    stop,
    get live() {
      return s;
    },
    /** Someone just came in: how it stands. */
    hello(p) {
      tell(p.id, stateMsg());
      if (s?.phase === 0 && !s.byHand) tell(p.id, { op: "feed", kind: "auto", text: WAITING });
    },
    /** A finished one's podium and who may send its picture (public tags), or null. */
    podium: (id) => podiums.get(id) ?? null,
    isBusy: (id) => !!s && (s.turn?.id === id || s.countdown?.id === id),
    async message(p, msg) {
      switch (msg.op) {
        case "combo": {
          if (!s?.turn || s.turn.id !== p.id || now() > s.turn.endAt + LATE) return;
          const check = checkCombo(msg);
          if (check.error) return;
          s.turn.best = Math.max(s.turn.best, check.points);
          return;
        }
        case "here":
        case "start":
        case "stop":
        case "say": {
          const name = await asHost(p, msg.token);
          if (!name) return tell(p.id, { op: "nohost" });
          // (whoever hosts doesn't ride: Julián 30-dic)
          p.seshHost = true;
          if (msg.op === "here") return;
          host = p.name || name;
          if (msg.op === "start") return start(null);
          if (msg.op === "stop") return stop();
          if (!s) return;
          const text = (io.clean ?? ((x) => x))(String(msg.text ?? "").replace(/\s+/g, " ").trim().slice(0, HOST_MAX));
          if (text) feed(text, "host", host);
          return;
        }
      }
    },
  };
}
