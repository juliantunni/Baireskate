/**
 * The SESH (Julián 30-dic): the park's event, Wednesdays 19 h and Saturdays 12 h (Buenos Aires), 30 minutes. Everyone online takes
 * turns of TURN_MS to land the best combo they can: in a random order, nobody twice until everyone's had a go (then another round).
 * While someone rides, the next one (picked at random) is asked whether they want to go next; a no, or no answer in ASK_MS, and the
 * one after is asked. Each turn has a COUNTDOWN_MS countdown ("El turno de X comienza en…"), and at its end the rider is sent to the
 * park's entrance to start their run. A turn's score is its best combo (checked as a duel's); the sesh's ranking keeps each one's best.
 *
 * Everything that happens goes out as "feed" lines (the game shows them in its broadcast and in the chat), and a host (a moderator,
 * signed in at the game's /admin: the game's server vouches for their token) can add their own lines, and start or end a sesh by hand.
 * Bots don't take part. The server owns it all: who's next, the clock, the scores.
 *
 * Messages, all { t: "sesh", op }:
 *   to everyone  state { on, id, endsIn, turn: { id, name, left } | null, countdown: { id, name, in } | null, next, rank, host } (ms from now)
 *                feed { kind: "auto" | "host", name?, text }
 *   to one       ask { in } (go next?), asked (too late), go { left } (your turn: to the entrance), nohost
 *   from players yes / no (the ask), combo { names, base, multiplier }, start / stop / say { text } (hosts, with `token`)
 */
import { checkCombo } from "./duel.mjs";

/** Same as the game's SESH_TIMES (SESH v03/lib/weekly.ts). */
export const SESH_TIMES = [
  { weekday: 3, hour: 19 },
  { weekday: 6, hour: 12 },
];
export const SESH_MS = 30 * 60_000;
export const TURN_MS = 20_000;
export const COUNTDOWN_MS = 5000;
export const ASK_MS = 10_000;
/** A combo landed just after the bell still counts (its last trick was in time). */
export const LATE_MS = 2000;
/** How many of the ranking go out with the state. */
export const RANK_SHOWN = 5;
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
const place = (n) => `${n}.º`;

/**
 * @param {{ players: Map<string, any>, send: (ws: any, msg: object) => void, broadcast: (msg: object) => void, now?: () => number,
 *   random?: () => number, otherBusy?: (id: string) => boolean, verifyHost?: (token: string) => Promise<string | null>,
 *   clean?: (text: string) => string }} io
 */
export function createSesh(io, timing = {}) {
  const now = io.now ?? Date.now;
  const random = io.random ?? Math.random;
  const LENGTH = timing.seshMs ?? SESH_MS;
  const TURN = timing.turnMs ?? TURN_MS;
  const COUNT = timing.countdownMs ?? COUNTDOWN_MS;
  const ASK = timing.askMs ?? ASK_MS;
  const LATE = timing.lateMs ?? LATE_MS;
  const auto = timing.auto ?? true;

  /** @type {null | { id: string, startAt: number, endAt: number, slot: number | null, best: Map<string, { name: string, best: number }>, done: Set<string>, declined: Set<string>, turn: null | { id: string, tag: string, name: string, startAt: number, endAt: number, best: number }, countdown: null | { id: string, tag: string, name: string, at: number }, next: null | { id: string, tag: string, name: string }, asking: null | { id: string, tag: string, until: number } }} */
  let s = null;
  /** The scheduled slots already run (their start), so ending one by hand doesn't start it again. */
  const ran = new Set();
  let nextId = 1;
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
      endsIn: s.endAt - t,
      turn: s.turn ? { id: s.turn.id, name: s.turn.name, left: s.turn.endAt - t } : null,
      countdown: s.countdown ? { id: s.countdown.id, name: s.countdown.name, in: s.countdown.at - t } : null,
      next: s.next ? { id: s.next.id, name: s.next.name } : null,
      rank: rank().slice(0, RANK_SHOWN).map(({ name, best }) => ({ name, best })),
      host,
    };
  };
  const push = () => everyone(stateMsg());

  const humans = () => [...io.players.values()].filter((p) => !p.bot);
  const inUse = (id) => s && (s.turn?.id === id || s.countdown?.id === id || s.next?.id === id || s.asking?.id === id);

  /** Whom to ask next: someone who hasn't gone this round nor said no to it; a new round once everyone has. */
  function candidate() {
    if (!s) return null;
    const free = (p) => !inUse(p.id) && !io.otherBusy?.(p.id);
    let pool = humans().filter((p) => free(p) && !s.done.has(p.tag) && !s.declined.has(p.tag));
    if (pool.length === 0 && humans().some((p) => free(p) && (s.done.has(p.tag) || s.declined.has(p.tag)))) {
      // Everyone's had their go (or passed): another round.
      s.done.clear();
      s.declined.clear();
      pool = humans().filter(free);
    }
    if (pool.length === 0) return null;
    return pool[Math.floor(random() * pool.length)] ?? null;
  }

  function ask() {
    if (!s || s.asking || s.next) return;
    const p = candidate();
    if (!p) return;
    s.asking = { id: p.id, tag: p.tag, until: now() + ASK };
    tell(p.id, { op: "ask", in: ASK });
  }

  function answer(p, yes) {
    if (!s?.asking || s.asking.id !== p.id) return;
    s.asking = null;
    if (yes) {
      s.next = { id: p.id, tag: p.tag, name: p.name };
      push();
    } else {
      s.declined.add(p.tag);
      ask();
    }
  }

  function start(slot = null) {
    if (s) return;
    const t = now();
    s = { id: `sesh${nextId++}`, startAt: t, endAt: (slot ?? t) + LENGTH, slot, best: new Map(), done: new Set(), declined: new Set(), turn: null, countdown: null, next: null, asking: null };
    if (slot !== null) ran.add(slot);
    feed(`¡Arrancó la SESH! ${Math.round((s.endAt - t) / 60_000)} minutos de turnos de ${TURN / 1000} segundos: el mejor combo gana.`);
    push();
    ask();
  }

  function endTurn() {
    if (!s?.turn) return;
    const t = s.turn;
    s.turn = null;
    s.done.add(t.tag);
    const had = s.best.get(t.tag);
    if (t.best > 0 && (!had || t.best > had.best)) s.best.set(t.tag, { name: t.name, best: t.best });
    else if (had) had.name = t.name;
    if (t.best > 0) {
      const at = rank().findIndex((r) => r.tag === t.tag) + 1;
      feed(`${t.name} hizo ${fmt(t.best)} puntos. Va ${place(at)} en la sesh.`);
    } else {
      feed(`${t.name} no cayó ningún combo en su turno.`);
    }
  }

  function stop() {
    if (!s) return;
    if (s.turn) endTurn();
    if (s.asking) tell(s.asking.id, { op: "asked" });
    const top = rank().slice(0, 3);
    feed(top.length ? `Terminó la SESH. ${top.map((r, i) => `${place(i + 1)} ${r.name} (${fmt(r.best)})`).join(" · ")}` : "Terminó la SESH. Nadie cayó un combo esta vez.");
    s = null;
    push();
  }

  function tick() {
    const t = now();
    if (!s && auto) {
      const slot = scheduledAt(t);
      if (slot !== null && !ran.has(slot)) start(slot);
    }
    if (!s) return;
    if (t >= s.endAt) return stop();
    // (gone, or busy elsewhere: whoever it was, the next one)
    if (s.asking && (t >= s.asking.until || !io.players.has(s.asking.id))) {
      const p = io.players.get(s.asking.id);
      s.declined.add(s.asking.tag);
      if (p) tell(p.id, { op: "asked" });
      s.asking = null;
    }
    if (s.next && !io.players.has(s.next.id)) {
      s.next = null;
      push();
    }
    if (s.countdown && !io.players.has(s.countdown.id)) {
      s.done.add(s.countdown.tag);
      s.countdown = null;
      push();
    }
    if (s.turn && (t >= s.turn.endAt + LATE || !io.players.has(s.turn.id))) {
      endTurn();
      push();
    }
    // Nobody riding nor counting down: the one who said yes gets their countdown.
    if (!s.turn && !s.countdown && s.next) {
      s.countdown = { ...s.next, at: t + COUNT };
      s.next = null;
      feed(`El turno de ${s.countdown.name} empieza en ${COUNT / 1000} segundos.`);
      push();
    }
    if (s.countdown && t >= s.countdown.at) {
      const c = s.countdown;
      s.countdown = null;
      s.turn = { id: c.id, tag: c.tag, name: c.name, startAt: t, endAt: t + TURN, best: 0 };
      tell(c.id, { op: "go", left: TURN });
      push();
    }
    ask();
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
    },
    leave() {
      // (tick sees who's gone)
    },
    isBusy: (id) => !!s && (s.turn?.id === id || s.countdown?.id === id),
    async message(p, msg) {
      switch (msg.op) {
        case "yes":
        case "no":
          return answer(p, msg.op === "yes");
        case "combo": {
          if (!s?.turn || s.turn.id !== p.id || now() > s.turn.endAt + LATE) return;
          const check = checkCombo(msg);
          if (check.error) return;
          s.turn.best = Math.max(s.turn.best, check.points);
          return;
        }
        case "start":
        case "stop":
        case "say": {
          const name = await asHost(p, msg.token);
          if (!name) return tell(p.id, { op: "nohost" });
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
