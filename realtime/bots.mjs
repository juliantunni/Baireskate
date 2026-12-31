/**
 * Bots in the park: a few riders (the cockroach) who come in, skate a while and leave, like players.
 * Each one is on for SESSION_MS out of every WINDOW_MS, starting at a random moment of each window
 * (so at times all of them are on, at times two, one or none).
 *
 * What they skate are the lines recorded by hand for the home screen (the game's /api/home-lines, from
 * every spot): real riding, tricks and all. Between lines they're gone for a moment (like someone going
 * back to the start) and show up at the next one. Some landings go wrong (a fall made here, along the
 * line's own path); at times they stand around (lines recorded standing). No photos and no frozen stops:
 * standing frozen in place looked wrong (Julián, 25-dic).
 *
 * No connection and no account: the live server shows them like anyone online (server.mjs), and they
 * don't skate for points, duels or competitions.
 */

/** Each one comes once an hour, for 10 minutes (Julián, 26-dic). */
export const WINDOW_MS = 60 * 60_000;
export const SESSION_MS = 10 * 60_000;
/** The spots of the home screen (MENU_SPOTS, lib/skate/menu-view.ts): the lines come from all of them. */
export const SPOTS = ["entrepiso", "cradle", "piramide", "crail", "honda", "tubo"];

/**
 * Who they are. The cockroaches (Julián, 26-dic): all called Cucaracha, with no level shown (level 1 isn't
 * shown), each one 10 minutes at a random moment of every hour. The cats (Julián, 27-dic): nann, cofi and
 * BLDX, taking turns, 10 minutes each of every 30 (always one of them on). To take a group out, delete its lines.
 */
export const RIDERS = [
  { name: "Cucaracha", char: "cucaracha", lvl: 1, board: { deck: "#2f7d4f", grip: "#1d1b22", wheels: "#f3e6b8", trucks: "#b8bec8" } },
  { name: "Cucaracha", char: "cucaracha", lvl: 1, board: { deck: "#c8342a", grip: "#24212b", wheels: "#ffffff", trucks: "#8d95a3" } },
  { name: "Cucaracha", char: "cucaracha", lvl: 1, board: { deck: "#e2b13c", grip: "#2b2830", wheels: "#f8f0d0", trucks: "#a8b0c8" } },
  { name: "nann", char: "gato_persia", lvl: 1, turn: 0, board: { deck: "#7a4fd1", grip: "#1d1b22", wheels: "#f8f0d0", trucks: "#b8bec8" } },
  { name: "cofi", char: "gato_brunito", lvl: 1, turn: 1, board: { deck: "#2a8fc8", grip: "#24212b", wheels: "#ffffff", trucks: "#8d95a3" } },
  { name: "BLDX", char: "gato_vaca", lvl: 1, turn: 2, board: { deck: "#1b1b1f", grip: "#2b2830", wheels: "#f36b2a", trucks: "#a8b0c8" } },
];
/**
 * The cats' names, taken in turns (Julián, 31-dic): each time a cat comes in it takes one of these, never one
 * that's online already nor the one it had last time, so they don't stand out as the same three bots.
 */
export const CAT_NAMES = ["RamZ", "Lila", "dennn", "Tuku", "marito", "CruXiS", "777Seph", "Kane", "LeoSk8", "Brun", "Pup3t", "merlO", "Mumi", "Brubruuu", "xofi", "N30", "Flo~"];
/** The cats' turns: each one's 10 minutes, one after the other, in every half hour. */
export const TURN_MS = 30 * 60_000;
export const TURN_LEN_MS = 10 * 60_000;
/** Is this rider (number `i` in RIDERS) on at `now`? */
export function onNow(i, now) {
  const turn = RIDERS[i]?.turn;
  if (turn === undefined) return scheduled(i, now);
  const into = ((now % TURN_MS) + TURN_MS) % TURN_MS;
  return into >= turn * TURN_LEN_MS && into < (turn + 1) * TURN_LEN_MS;
}

/** Of the landings after a trick, how many end in a fall. */
const FALL_CHANCE = 0.09;
/** Next thing after a line: another line, or a still one (recorded standing). */
const STILL_CHANCE = 0.25;
const GONE_MS = [1200, 2600];
const STILL_MS = [6000, 14000];
/** A fall: sliding to a stop, on the floor, then up. */
const SLIDE_S = 0.5;
const BOARD_S = 0.85;
const DOWN_S = 1.4;
const UP_S = 0.9;

// The state's slots and flags (encodeState in the game's lib/skate/render3d/remote-skaters.ts).
const VISIBLE = 32;
const AIRBORNE = 4;
const SWITCH = 8;
const S = { crouch: 14, lean: 15, push: 16, flags: 17, stall: 18, lift: 19, speed: 20, bail: 21, trickT: 22, landing: 23, trick: 24, grind: 25, grab: 26, fs: 27 };
const BOARD_DROP = 0.25;

/** Same numbers every time for the same seed (when each one comes in, per window). */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** When (ms into the window) bot `i` comes in, in the window starting at `windowStart`. */
export const startIn = (i, windowStart) => Math.floor(seeded(Math.floor(windowStart / WINDOW_MS) * 31 + i * 7919 + 1)() * (WINDOW_MS - SESSION_MS));
/** Should bot `i` be on at `now`? */
export function scheduled(i, now) {
  const windowStart = Math.floor(now / WINDOW_MS) * WINDOW_MS;
  const from = windowStart + startIn(i, windowStart);
  return now >= from && now < from + SESSION_MS;
}

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const axis = (x, y, z, angle) => {
  const s = Math.sin(angle / 2);
  return [x * s, y * s, z * s, Math.cos(angle / 2)];
};

/** A recorded line, ready: when each state is, which are landings after a trick, and if it's a still one. */
export function prepare(line) {
  const { t, states } = line;
  const landings = [];
  let trickInAir = false;
  for (let i = 1; i < states.length; i++) {
    const air = (states[i][S.flags] & AIRBORNE) !== 0;
    if (air && (states[i][S.trick] >= 0 || states[i][S.grab] >= 0)) trickInAir = true;
    if ((states[i - 1][S.flags] & AIRBORNE) !== 0 && !air) {
      // (not in a fall that was recorded, and with room for ours)
      if (trickInAir && states[i][S.bail] < 0 && t.at(-1) - t[i] > 600) landings.push(i);
      trickInAir = false;
    }
  }
  const still = states.every((s) => s[S.trick] < 0 && Math.abs(s[S.speed]) < 3);
  const last = states.at(-1);
  return { id: line.id, t, states, landings, still, endsStopped: Math.abs(last[S.speed]) < 3 && (last[S.flags] & AIRBORNE) === 0 && last[S.bail] < 0 };
}

/** The clip's state at `ms` from its start (the one just before). */
function frameAt(clip, ms) {
  let k = 0;
  while (k + 1 < clip.t.length && clip.t[k + 1] <= ms) k++;
  return k;
}

/** Standing still where `s` is: no speed, no trick, board under the feet. */
function standing(s) {
  const out = s.slice();
  out[S.flags] = VISIBLE | (s[S.flags] & SWITCH);
  out[S.speed] = 0;
  out[S.lean] = 0;
  out[S.stall] = 0;
  out[S.lift] = 0;
  out[S.bail] = -1;
  out[S.trickT] = 0;
  out[S.landing] = 0;
  out[S.trick] = -1;
  out[S.grind] = -1;
  out[S.grab] = -1;
  out[S.fs] = 0;
  out[7] = s[0];
  out[8] = r2(s[1] - BOARD_DROP);
  out[9] = s[2];
  for (let i = 0; i < 4; i++) out[10 + i] = s[3 + i];
  return out;
}

/**
 * A fall `s` seconds in, from the landing at `from` in `clip`: the rider slides along where the line went,
 * slowing to a stop, and lies there (the game's fall posture comes from the bail slot); the board shoots
 * ahead tumbling. Then up, with the board back under the feet.
 */
export function fallState(clip, from, s) {
  const t0 = clip.t[from];
  const end = clip.t.at(-1);
  // How far along the line (ms of it) the rider and the board have gone: slowing to a stop.
  const along = (secs, stop, pace) => {
    const u = Math.min(secs, stop);
    return t0 + Math.min(end - t0, 1000 * pace * (u - (u * u) / (2 * stop)));
  };
  const at = (ms) => {
    const k = frameAt(clip, ms);
    // (if the line took off again there, keep to the floor it was on)
    let g = k;
    while (g > from && (clip.states[g][S.flags] & AIRBORNE) !== 0) g--;
    const st = clip.states[k];
    return { pos: [st[0], clip.states[g][1], st[2]], q: st.slice(3, 7) };
  };
  const landing = clip.states[from];
  const rider = at(along(s, SLIDE_S, 1));
  if (s >= DOWN_S) {
    const out = standing([...rider.pos, ...rider.q, ...landing.slice(7)]);
    out[S.push] = landing[S.push];
    out[S.crouch] = 0;
    return out;
  }
  const board = at(along(s, BOARD_S, 1.3));
  const b = Math.min(s, BOARD_S);
  const spin = 9 * (b - (b * b) / (2 * BOARD_S));
  const roll = Math.PI * Math.min(1, s / 0.35);
  const bq = qmul(axis(0, 1, 0, spin), qmul(board.q, axis(0, 0, 1, roll)));
  const out = new Array(28).fill(0);
  out.splice(0, 7, ...rider.pos.map(r2), ...rider.q.map(r3));
  out.splice(7, 7, r2(board.pos[0]), r2(board.pos[1] - BOARD_DROP), r2(board.pos[2]), ...bq.map(r3));
  out[S.crouch] = r2(Math.max(0, landing[S.crouch] * (1 - s / 0.4)));
  out[S.push] = landing[S.push];
  out[S.flags] = VISIBLE | (landing[S.flags] & SWITCH);
  out[S.speed] = r2(Math.max(0, landing[S.speed] * (1 - s / SLIDE_S)));
  out[S.bail] = r2(s);
  out[S.trick] = -1;
  out[S.grind] = -1;
  out[S.grab] = -1;
  return out;
}

const between = (random, [a, b]) => a + random() * (b - a);

/**
 * The bots. `io.newId()` gives each one its player number when it comes in; `io.join`, `io.leave`, `io.state`
 * and `io.photo` tell the park. `tick(now)` moves them (every server tick).
 */
export function createBots(io, { now: clock = Date.now, random = Math.random, count = RIDERS.length, always = false } = {}) {
  // (`always`: on all the time, for testing)
  const due = (i, at) => always || onNow(i, at);
  /** @type {ReturnType<typeof prepare>[]} */
  let clips = [];
  /** Who's on: id → bot. */
  const online = new Map();
  const bots = RIDERS.slice(0, count).map((rider, i) => ({ i, rider, on: null }));

  const inUse = () => new Set([...online.values()].map((b) => b.on.clip?.id));
  const pick = (still) => {
    const used = inUse();
    const free = clips.filter((c) => c.still === still && !used.has(c.id));
    return free.length ? free[Math.floor(random() * free.length)] : null;
  };

  function setState(bot, p) {
    const key = p.join(",");
    if (key === bot.pKey) return;
    bot.pKey = key;
    bot.p = p;
    bot.seq += 1;
    io.state(bot);
  }

  /** A line from its start: if one of its landings goes wrong, where. */
  function ride(bot, at) {
    const still = random() < STILL_CHANCE;
    const clip = pick(still) ?? pick(!still);
    if (!clip) return gone(bot, at);
    const fall = clip.still ? -1 : (clip.landings.find(() => random() < FALL_CHANCE) ?? -1);
    // (a still one: only a stretch of it)
    const from = clip.still ? clip.t[frameAt(clip, random() * Math.max(0, clip.t.at(-1) - STILL_MS[1]))] : 0;
    const until = clip.still ? from + between(random, STILL_MS) : clip.t.at(-1);
    bot.on.mode = "line";
    Object.assign(bot.on, { clip, at: at - from, fall, until });
  }

  function gone(bot, at) {
    bot.on.mode = "gone";
    bot.on.until = at + between(random, GONE_MS);
    if (bot.p) setState(bot, Object.assign(bot.p.slice(), { [S.flags]: 0 }));
  }

  /** Done with what they were doing: leave if their time's up, otherwise the next thing. */
  function next(bot, at) {
    if (!due(bot.i, at)) return leave(bot);
    if (bot.on.mode !== "gone") return gone(bot, at);
    ride(bot, at);
  }

  /** A name for a cat coming in: from CAT_NAMES, not one on now nor its last one. (The cockroaches keep theirs.) */
  function nameFor(bot) {
    if (bot.rider.turn === undefined) return bot.rider.name;
    const taken = new Set([...online.values()].map((b) => b.name));
    if (bot.lastName) taken.add(bot.lastName);
    const free = CAT_NAMES.filter((n) => !taken.has(n));
    const pool = free.length ? free : CAT_NAMES;
    return pool[Math.floor(random() * pool.length)] ?? bot.rider.name;
  }

  function join(bot, at) {
    const id = io.newId();
    const name = nameFor(bot);
    bot.lastName = name;
    Object.assign(bot, {
      id: `s${id}`,
      num: id,
      // (a new tag with each name: someone new each time)
      tag: bot.rider.turn === undefined ? `bot${bot.i}` : `bot${bot.i}x${id}`,
      name,
      char: bot.rider.char,
      board: bot.rider.board,
      lvl: bot.rider.lvl,
      pub: false,
      art: "",
      fit: "",
      best: 0,
      voice: false,
      p: null,
      pKey: "",
      seq: 0,
      bot: true,
    });
    bot.on = { mode: "gone", until: 0, clip: null };
    ride(bot, at);
    step(bot, at);
    online.set(bot.id, bot);
    io.join(bot);
  }

  function leave(bot) {
    online.delete(bot.id);
    bot.on = null;
    io.leave(bot);
  }

  function step(bot, at) {
    const on = bot.on;
    if (on.mode === "gone") {
      if (at >= on.until) next(bot, at);
      return;
    }
    const ms = at - on.at;
    if (on.mode === "fall") {
      const s = (at - on.from) / 1000;
      setState(bot, fallState(on.clip, on.fall, s));
      if (s >= DOWN_S + UP_S) next(bot, at);
      return;
    }
    // A line.
    const k = frameAt(on.clip, ms);
    if (on.fall >= 0 && k >= on.fall) {
      Object.assign(on, { mode: "fall", from: at });
      setState(bot, fallState(on.clip, on.fall, 0));
      return;
    }
    setState(bot, on.clip.states[k]);
    if (ms >= on.until) next(bot, at);
  }

  return {
    /** Who's on now. */
    online,
    isBot: (id) => online.has(id),
    setClips(lines) {
      clips = lines.map(prepare).filter((c) => c.states.length >= 10);
    },
    get clips() {
      return clips;
    },
    tick(at = clock()) {
      if (!clips.length) return;
      for (const bot of bots) {
        if (!bot.on && due(bot.i, at)) join(bot, at);
        else if (bot.on) step(bot, at);
      }
    },
    /** Someone said hi to a bot: it says hi back, a moment later. */
    waved(id, reply) {
      const bot = online.get(id);
      if (!bot || clock() - (bot.wavedAt ?? 0) < 4000) return;
      bot.wavedAt = clock();
      setTimeout(() => online.has(id) && reply(bot), 900 + random() * 1600);
    },
  };
}

/** The lines from the game's server (all spots). */
export async function loadLines(base, fetcher = fetch) {
  const lines = [];
  for (const spot of SPOTS) {
    try {
      const res = await fetcher(`${base.replace(/\/$/, "")}/api/home-lines?spot=${spot}`, { signal: AbortSignal.timeout(15_000), headers: { "user-agent": "sesh-live-bots" } });
      if (!res.ok) continue;
      const body = await res.json();
      for (const l of body.lines ?? []) if (Array.isArray(l?.t) && Array.isArray(l?.states) && l.t.length === l.states.length) lines.push(l);
    } catch {
      // (that spot another time)
    }
  }
  return lines;
}
