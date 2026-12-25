/**
 * Group competitions: someone picks a mode, everyone else in the park gets an
 * invitation to join, a countdown, then:
 *
 *   race    Carrera: everyone lines up behind the start line and races two
 *           laps of rings round the park, in order (some up in the air: ollie).
 *           It ends when the podium is complete: the top 3 (with 4 or more
 *           racers) or all but one (3 racers: 2; 2 racers: the winner). Prestige
 *           by place, more the more racers there were.
 *           (The nitro is the game's: combos fill it; the server only checks
 *           nobody goes faster than MAX_SPEED.)
 *   zombie  Mancha zombi: 40 seconds; one player at random is a zombie and
 *           turns whoever it gets within a metre of. Whoever is still human at
 *           the end wins, with ZOMBIE_PTS of prestige for every zombie still
 *           in it; every zombie gets ZOMBIE_PTS for each human it turned itself.
 *           With only two it's plain tag: the zombie passes it on (and can't be
 *           tagged straight back); whoever is the zombie at the bell gets
 *           nothing, the other PRESTIGE_WIN.
 *   combo   Batalla de combos: the duel, for everyone: 30 seconds, the most
 *           points wins.
 *   skate   S.K.A.T.E: turns, flat tricks only (one trick a go: no grinds,
 *           manuals, grabs or ramps; the game checks that). Whoever sets lands a
 *           trick; everyone else in turn has to land the same one (same name,
 *           stance included) or takes a letter. The setter keeps setting until
 *           they miss; then the next one sets. On your last letter you get a
 *           second try. Five letters (S-K-A-T-E) and you're out; the last one in
 *           wins. A go not done in SKATE_TURN_MS is a miss.
 *
 * Like duels, the server owns it all: who's in, the clock, every ring pass
 * (checked against where the player really is), every tag (worked out here from
 * the positions players send), every combo, and who won. Winners get prestige;
 * the game's own server checks a claim against the result kept here
 * (GET /comp/<id>) before paying it, once.
 */
import { checkCombo } from "./duel.mjs";
import { HUMAN_STARTS, RACE_GRID, RACE_LAPS, RACE_RINGS, ZOMBIE_START } from "./race-course.mjs";

export const MODES = { race: "Carrera", zombie: "Mancha zombi", combo: "Batalla de combos", skate: "S.K.A.T.E" };
export const LOBBY_MS = 20_000;
export const COUNTDOWN_MS = 4000;
export const ZOMBIE_MS = 40_000;
export const COMBO_MS = 30_000;
/** S.K.A.T.E: the longest a game goes on (then the fewest letters win), and each go's time. */
export const SKATE_MS = 15 * 60_000;
export const SKATE_TURN_MS = 30_000;
export const SKATE_WORD = "SKATE";
/** A race ends this long after it starts at the latest… */
export const RACE_MAX_MS = 180_000;
/** …or this long after the winner crosses the line (time for second and third). */
export const RACE_TAIL_MS = 25_000;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
/** Prestige for each winner (race, combo battle). */
export const PRESTIGE_WIN = 10;
/** Mancha zombi: a survivor's prestige for each zombie left in the game, a zombie's for each human it turned. */
export const ZOMBIE_PTS = 5;
/** Mancha of two: after passing it on, this long before it can come straight back. */
export const TAG_BACK_MS = 2000;
/** Carrera: how many have to cross the line for it to end. */
export const raceFinishers = (racers) => (racers > 3 ? 3 : Math.max(1, racers - 1));
/** Carrera: prestige for a place (1-based) among `racers`: the winner's grows with the field, then half, then a quarter. */
export function racePrestige(place, racers) {
  const top = PRESTIGE_WIN + 2 * Math.max(0, racers - 2);
  return place === 1 ? top : place === 2 ? Math.round(top / 2) : place === 3 ? Math.round(top / 4) : 0;
}
/** A zombie gets you within this distance (15 units = 1 m). */
export const TAG_DIST = 15;
/** A ring pass counts only if the player's last known position is this close to it. */
const RING_NEAR = 110;
/** No one rides faster than this (units a second): passes closer together than that are made up. */
const MAX_SPEED = 450;
/** A position older than this doesn't count (for tags and passes). */
const FRESH_MS = 1500;
const LATE_MS = 2000;
const MIN_COMBO_GAP_MS = 250;
const TICK_MS = 100;
/** Results are kept this long for prize claims. */
const RESULT_KEEP_MS = 15 * 60_000;
const OPEN_GAP_MS = 5000;

const RACE_PASSES = RACE_RINGS.length * RACE_LAPS;
/** The ring a pass number goes through: the first lap starts at ring 1 and every lap ends on the start line (ring 0). */
export const ringOfPass = (n) => RACE_RINGS[(n + 1) % RACE_RINGS.length];

/**
 * @param {{ players: Map<string, any>, send: (ws: any, msg: object) => void, broadcast: (msg: object) => void, now?: () => number, random?: () => number, otherBusy?: (id: string) => boolean }} io
 */
export function createComps(io, timing = {}) {
  const now = io.now ?? Date.now;
  const random = io.random ?? Math.random;
  const LOBBY = timing.lobbyMs ?? LOBBY_MS;
  const COUNTDOWN = timing.countdownMs ?? COUNTDOWN_MS;
  const LENGTH = { race: timing.raceMs ?? RACE_MAX_MS, zombie: timing.zombieMs ?? ZOMBIE_MS, combo: timing.comboMs ?? COMBO_MS, skate: timing.skateMs ?? SKATE_MS };
  const TURN = timing.skateTurnMs ?? SKATE_TURN_MS;

  /**
   * Competitions going on: at most one open to the whole park at a time, plus
   * private 1 vs 1 challenges (one player invites another, who has to accept).
   */
  const live = new Map();
  const publicComp = () => [...live.values()].find((c) => !c.private) ?? null;
  const isOn = (c) => live.get(c.id) === c;
  const results = new Map();
  let lastOpen = new Map();

  const nameOf = (id) => io.players.get(id)?.name ?? "Skater";
  const tell = (id, msg) => {
    const p = io.players.get(id);
    if (p) io.send(p.ws, { t: "comp", ...msg });
  };
  const everyone = (msg) => io.broadcast({ t: "comp", ...msg });
  /** Who hears about a competition: everyone, or for a private one only its two players. */
  const audience = (c, msg) => {
    if (!c.private) return everyone(msg);
    for (const id of new Set([...c.players, c.to])) tell(id, msg);
  };
  const chat = (text) => io.broadcast({ t: "chat", system: true, text });
  const busy = (id, except = null) => [...live.values()].some((c) => c !== except && (c.players.includes(id) || (c.private && c.phase === "lobby" && c.to === id)));
  const roster = (c) => c.players.map((id) => ({ id, name: nameOf(id) }));
  const fresh = (p) => Array.isArray(p?.p) && now() - (p.pAt ?? 0) < FRESH_MS;

  const lobbyMsg = (c) => ({
    op: "lobby",
    id: c.id,
    mode: c.mode,
    host: { id: c.host, name: nameOf(c.host) },
    players: roster(c),
    ms: Math.max(0, c.until - now()),
    min: MIN_PLAYERS,
    max: c.private ? 2 : MAX_PLAYERS,
    ...(c.private ? { private: true, to: { id: c.to, name: nameOf(c.to) } } : {}),
  });

  const stop = (c) => {
    clearTimeout(c.timer);
    clearTimeout(c.endTimer);
    clearInterval(c.tick);
    if (c.skate) clearTimeout(c.skate.timer);
    if (isOn(c)) live.delete(c.id);
  };

  const cancel = (c, text) => {
    stop(c);
    audience(c, { op: "closed", id: c.id, text });
  };

  // --- Starting -----------------------------------------------------------------

  const start = (c) => {
    if (!isOn(c) || c.phase !== "lobby") return;
    if (c.players.length < MIN_PLAYERS) return cancel(c, c.private ? `${nameOf(c.to)} no respondió el desafío.` : `No se sumó nadie a la ${MODES[c.mode].toLowerCase()}.`);
    clearTimeout(c.timer);
    c.phase = "countdown";
    c.startAt = now() + COUNTDOWN;
    c.endAt = c.startAt + LENGTH[c.mode];
    const spots = new Map();
    if (c.mode === "race") {
      c.race = { progress: {}, lastPass: {}, finished: [], racers: c.players.length };
      c.players.forEach((id, i) => {
        c.race.progress[id] = 0;
        c.race.lastPass[id] = c.startAt;
        spots.set(id, RACE_GRID[i % RACE_GRID.length]);
      });
    } else if (c.mode === "zombie") {
      const first = c.players[Math.floor(random() * c.players.length)];
      c.zombie = { first, zombies: [first], order: [], turned: {}, duo: c.players.length === 2, tagAt: 0 };
      const starts = [...HUMAN_STARTS].sort(() => random() - 0.5);
      let k = 0;
      for (const id of c.players) spots.set(id, id === first ? ZOMBIE_START : starts[k++ % starts.length]);
    } else {
      if (c.mode === "skate") {
        // Who sets first: whoever called it; then round in the order they joined.
        c.skate = { order: [...c.players], letters: Object.fromEntries(c.players.map((id) => [id, 0])), out: [], setter: c.host, trick: null, queue: [], turn: null, role: "set", second: false, go: 0, until: 0, timer: null, last: null };
      }
      c.combo = { scores: Object.fromEntries(c.players.map((id) => [id, 0])), lastCombo: {} };
      // Everyone goes to where whoever called it is.
      const host = io.players.get(c.host);
      const at = Array.isArray(host?.p) ? { x: host.p[0], y: host.p[2] } : null;
      if (at) for (const id of c.players) if (id !== c.host) spots.set(id, { ...at, heading: null });
    }
    const base = {
      op: "start",
      id: c.id,
      mode: c.mode,
      players: roster(c),
      countdownMs: COUNTDOWN,
      durationMs: LENGTH[c.mode],
      ...(c.zombie ? { zombies: c.zombie.zombies } : {}),
      ...(c.skate ? { skate: skateState(c) } : {}),
    };
    for (const p of io.players.values()) {
      const mine = c.players.includes(p.id);
      // A private challenge: only its two players see it.
      if (c.private && !mine) continue;
      io.send(p.ws, { t: "comp", ...base, in: mine, ...(mine && spots.has(p.id) ? { spot: spots.get(p.id) } : {}) });
    }
    chat(c.private ? `¡Desafío! ${MODES[c.mode]}: ${c.players.map(nameOf).join(" vs ")}.` : `¡${MODES[c.mode]}! ${c.players.map(nameOf).join(", ")}.`);
    c.timer = setTimeout(() => {
      if (!isOn(c)) return;
      c.phase = "live";
      if (c.mode === "zombie") c.tick = setInterval(() => zombieTick(c), TICK_MS);
      if (c.mode === "skate" && skateSet(c, c.skate.setter)) skateTell(c);
    }, COUNTDOWN);
    c.endTimer = setTimeout(() => finish(c), COUNTDOWN + LENGTH[c.mode] + (c.mode === "combo" ? LATE_MS : 0));
  };

  // --- Mancha zombi -------------------------------------------------------------

  /** Carrera: enough racers over the line (fewer needed if some left), or everyone still in it is. */
  const raceOver = (c) => {
    const done = c.race.finished.length;
    if (done === 0) return false;
    return done >= Math.min(raceFinishers(c.race.racers), raceFinishers(c.players.length)) || c.players.every((id) => c.race.finished.some((f) => f.id === id));
  };
  const humans = (c) => c.players.filter((id) => !c.zombie.zombies.includes(id));

  const zombieTick = (c) => {
    if (!isOn(c) || c.phase !== "live") return;
    // Two of them: tag. The zombie passes it on (not straight back).
    if (c.zombie.duo) {
      const zid = c.zombie.zombies[0];
      const hid = humans(c)[0];
      const z = io.players.get(zid);
      const h = io.players.get(hid);
      if (!zid || !hid || !fresh(z) || !fresh(h) || now() - c.zombie.tagAt < TAG_BACK_MS) return;
      if (Math.hypot(z.p[0] - h.p[0], z.p[1] - h.p[1], z.p[2] - h.p[2]) >= TAG_DIST) return;
      c.zombie.zombies = [hid];
      c.zombie.tagAt = now();
      c.zombie.turned[zid] = (c.zombie.turned[zid] ?? 0) + 1;
      audience(c, { op: "infected", id: c.id, who: hid, by: zid, zombies: c.zombie.zombies, duo: true });
      chat(`🧟 ${nameOf(zid)} le pasó la mancha a ${nameOf(hid)}.`);
      return;
    }
    for (const zid of [...c.zombie.zombies]) {
      const z = io.players.get(zid);
      if (!fresh(z)) continue;
      for (const hid of humans(c)) {
        const h = io.players.get(hid);
        if (!fresh(h)) continue;
        const d = Math.hypot(z.p[0] - h.p[0], z.p[1] - h.p[1], z.p[2] - h.p[2]);
        if (d >= TAG_DIST) continue;
        c.zombie.zombies.push(hid);
        c.zombie.order.push(hid);
        c.zombie.turned[zid] = (c.zombie.turned[zid] ?? 0) + 1;
        audience(c, { op: "infected", id: c.id, who: hid, by: zid, zombies: c.zombie.zombies });
        chat(`🧟 ${nameOf(zid)} contagió a ${nameOf(hid)}.`);
      }
    }
    if (humans(c).length === 0) finish(c);
  };

  // --- S.K.A.T.E -----------------------------------------------------------------

  const skateIn = (c) => c.players.filter((id) => !c.skate.out.includes(id));
  const skateState = (c) => {
    const k = c.skate;
    return {
      letters: k.letters,
      out: k.out,
      turn: k.turn,
      role: k.role,
      trick: k.trick,
      setter: k.setter,
      second: k.second,
      go: k.go,
      ms: Math.max(0, k.until - now()),
      ...(k.last ? { last: k.last } : {}),
    };
  };
  const skateTell = (c) => audience(c, { op: "skate", id: c.id, ...skateState(c) });
  /** The next one still in after `id`, round the order they joined in. */
  const skateAfter = (c, id) => {
    const order = c.skate.order;
    const i = order.indexOf(id);
    for (let k = 1; k <= order.length; k++) {
      const next = order[(i + k) % order.length];
      if (next !== id && !c.skate.out.includes(next) && c.players.includes(next)) return next;
    }
    return null;
  };
  /** `who`'s go (to set or to match), on the clock. (Callers tell everyone.) */
  const skateGo = (c, who, role) => {
    const k = c.skate;
    clearTimeout(k.timer);
    k.turn = who;
    k.role = role;
    k.go += 1;
    k.until = now() + TURN;
    const go = k.go;
    k.timer = setTimeout(() => {
      if (isOn(c) && c.skate.go === go) skateAttempt(c, who, { go, landed: false, why: "se le acabó el tiempo" });
    }, TURN);
  };
  /** `who` sets: a new trick (the last one's forgotten). Returns false when the game's over. */
  const skateSet = (c, who) => {
    const k = c.skate;
    if (!who || skateIn(c).length < 2) {
      finish(c);
      return false;
    }
    k.setter = who;
    k.trick = null;
    k.queue = [];
    k.second = false;
    skateGo(c, who, "set");
    return true;
  };
  const skateNextMatch = (c) => {
    const k = c.skate;
    k.queue = k.queue.filter((id) => !k.out.includes(id) && c.players.includes(id));
    const next = k.queue.shift();
    k.second = false;
    // Everyone had their go: the setter sets again (they keep it till they miss).
    if (!next) return skateSet(c, k.out.includes(k.setter) || !c.players.includes(k.setter) ? skateAfter(c, k.setter) : k.setter);
    skateGo(c, next, "match");
    return true;
  };
  /** A go: landed (and the trick's name) or not. */
  const skateAttempt = (c, who, msg) => {
    const k = c.skate;
    if (c.phase !== "live" || k.turn !== who || Number(msg.go) !== k.go) return;
    const name = typeof msg.name === "string" ? msg.name.slice(0, 40) : "";
    const landed = msg.landed === true && name.length > 0;
    const why = typeof msg.why === "string" ? msg.why.slice(0, 60) : "";
    let going = true;
    if (k.role === "set") {
      if (landed) {
        k.trick = name;
        k.queue = [];
        for (let id = skateAfter(c, who); id && id !== who; id = skateAfter(c, id)) k.queue.push(id);
        chat(`🛹 ${nameOf(who)} puso: ${name}.`);
        k.last = { who, ok: true, name, set: true };
        going = skateNextMatch(c);
      } else {
        // Missed setting: no letter, the next one sets.
        k.last = { who, ok: false, name, why, set: true };
        going = skateSet(c, skateAfter(c, who));
      }
    } else if (landed && name === k.trick) {
      k.last = { who, ok: true, name };
      going = skateNextMatch(c);
    } else {
      const missWhy = landed ? `hizo ${name}` : why;
      if (k.letters[who] === SKATE_WORD.length - 1 && !k.second) {
        // On the last letter: one more try.
        k.last = { who, ok: false, name, why: missWhy, again: true };
        skateGo(c, who, "match");
        k.second = true;
      } else {
        k.letters[who] = (k.letters[who] ?? 0) + 1;
        const word = SKATE_WORD.slice(0, k.letters[who]);
        k.last = { who, ok: false, name, why: missWhy, letter: word };
        if (k.letters[who] >= SKATE_WORD.length) {
          k.out.push(who);
          chat(`🛹 ${nameOf(who)}: ${SKATE_WORD.split("").join(".")}. Afuera.`);
        } else chat(`🛹 ${nameOf(who)} no lo sacó: ${word.split("").join(".")}.`);
        going = skateIn(c).length >= 2 ? skateNextMatch(c) : (finish(c), false);
      }
    }
    if (going && isOn(c)) skateTell(c);
  };

  // --- Results ------------------------------------------------------------------

  const finish = (c) => {
    if (!isOn(c)) return;
    stop(c);
    let podium = [];
    let winners = [];
    if (c.mode === "race") {
      const done = c.race.finished.map((f) => f.id);
      const rest = c.players
        .filter((id) => !done.includes(id))
        .sort((a, b) => (c.race.progress[b] ?? 0) - (c.race.progress[a] ?? 0) || (c.race.lastPass[a] ?? 0) - (c.race.lastPass[b] ?? 0));
      podium = [
        ...c.race.finished.map((f, i) => ({ id: f.id, name: nameOf(f.id), place: i + 1, ms: f.ms, done: true })),
        ...rest.map((id, i) => ({ id, name: nameOf(id), place: done.length + i + 1, laps: Math.floor((c.race.progress[id] ?? 0) / RACE_RINGS.length), rings: c.race.progress[id] ?? 0, done: false })),
      ];
      // First over the line; if nobody finished, whoever got furthest.
      const top = podium[0];
      if (top && (top.done || (c.race.progress[top.id] ?? 0) > 0)) winners = [top.id];
    } else if (c.mode === "zombie") {
      const alive = humans(c);
      // Nobody left human: the zombie (or zombies) who turned the most.
      const most = Math.max(0, ...c.zombie.zombies.map((id) => c.zombie.turned[id] ?? 0));
      winners = c.zombie.duo ? alive : alive.length > 0 ? alive : c.zombie.zombies.filter((id) => most > 0 && (c.zombie.turned[id] ?? 0) === most);
      podium = c.players.map((id) => ({ id, name: nameOf(id), zombie: c.zombie.zombies.includes(id), first: id === c.zombie.first, turned: c.zombie.turned[id] ?? 0 }));
    } else if (c.mode === "skate") {
      const k = c.skate;
      // Fewest letters first; among those out, whoever went out last.
      const rank = (id) => (k.out.includes(id) ? 100 + (k.out.length - k.out.indexOf(id)) : k.letters[id] ?? 0);
      const all = [...new Set([...c.players, ...k.out])];
      podium = all.sort((a, b) => rank(a) - rank(b)).map((id, i) => ({ id, name: nameOf(id), place: i + 1, letters: SKATE_WORD.slice(0, k.letters[id] ?? 0) }));
      const alive = skateIn(c);
      const best = Math.min(...alive.map((id) => k.letters[id] ?? 0));
      winners = alive.filter((id) => (k.letters[id] ?? 0) === best);
    } else {
      const scores = c.combo.scores;
      podium = [...c.players].sort((a, b) => (scores[b] ?? 0) - (scores[a] ?? 0)).map((id, i) => ({ id, name: nameOf(id), place: i + 1, score: scores[id] ?? 0 }));
      const best = podium[0]?.score ?? 0;
      if (best > 0) winners = podium.filter((p) => p.score === best).map((p) => p.id);
    }
    // Prestige for each player: the winners' in a race or battle; in mancha zombi, the survivors' for each
    // zombie left and each zombie's for each human it turned (each on their own, not as a team).
    const awards = {};
    if (c.mode === "zombie" && c.zombie.duo) {
      // Tag: the one who isn't the zombie at the bell; the zombie, nothing.
      for (const id of humans(c)) awards[id] = PRESTIGE_WIN;
    } else if (c.mode === "race") {
      for (const p of podium) if (p.done) awards[p.id] = racePrestige(p.place, c.race.racers);
    } else if (c.mode === "zombie") {
      const alive = humans(c);
      for (const id of alive) awards[id] = ZOMBIE_PTS * c.zombie.zombies.length;
      for (const id of c.zombie.zombies) if (c.zombie.turned[id]) awards[id] = ZOMBIE_PTS * c.zombie.turned[id];
    } else if (c.mode === "skate") {
      for (const id of winners) awards[id] = racePrestige(1, Object.keys(c.skate.letters).length);
    } else for (const id of winners) awards[id] = PRESTIGE_WIN;
    const prestige = winners.length > 0 ? PRESTIGE_WIN : 0;
    const byTag = {};
    for (const [id, points] of Object.entries(awards)) {
      const tag = io.players.get(id)?.tag;
      if (tag && points > 0) byTag[tag] = points;
    }
    const record = { id: c.id, mode: c.mode, at: now(), points: prestige, awards: byTag, winners: winners.map((id) => io.players.get(id)?.tag).filter(Boolean) };
    results.set(c.id, record);
    for (const [id, r] of results) if (now() - r.at > RESULT_KEEP_MS) results.delete(id);
    audience(c, { op: "result", id: c.id, mode: c.mode, podium: podium.slice(0, 8), winners: winners.map((id) => ({ id, name: nameOf(id) })), prestige, awards, players: c.players });
    const names = winners.map(nameOf);
    chat(
      names.length === 0
        ? `${MODES[c.mode]}: sin ganador.`
        : c.mode === "zombie" && humans(c).length === 0
          ? `Mancha zombi: no quedó ningún humano. ${names.length === 1 ? `Ganó ${names[0]}, que contagió más` : `Ganaron ${names.join(", ")}, que contagiaron más`}.`
          : `${MODES[c.mode]}: ${names.length === 1 ? `ganó ${names[0]}` : `ganaron ${names.join(", ")}`}.`,
    );
  };

  const drop = (c, id) => {
    c.players = c.players.filter((p) => p !== id);
    // A private challenge's lobby: either of the two leaving (or saying no) ends it.
    if (c.phase === "lobby" && c.private) return cancel(c, id === c.to ? `${nameOf(id)} no aceptó el desafío.` : "Se canceló el desafío.");
    if (c.phase === "lobby") {
      if (c.players.length === 0) return cancel(c, "Se canceló la competencia.");
      if (c.host === id) c.host = c.players[0];
      everyone(lobbyMsg(c));
      return;
    }
    if (c.players.length === 0) return cancel(c, "Se terminó la competencia: se fueron todos.");
    audience(c, { op: "left", id: c.id, who: id, players: roster(c) });
    if (c.mode === "zombie") {
      c.zombie.zombies = c.zombie.zombies.filter((z) => z !== id);
      // The zombies all left: another one at random.
      if (c.zombie.zombies.length === 0) {
        const next = c.players[Math.floor(random() * c.players.length)];
        c.zombie.zombies.push(next);
        audience(c, { op: "infected", id: c.id, who: next, by: null, zombies: c.zombie.zombies });
      }
      if (humans(c).length === 0) finish(c);
    }
    if (c.mode === "race" && raceOver(c)) finish(c);
    if (c.mode === "skate" && c.phase === "live") {
      const k = c.skate;
      k.queue = k.queue.filter((p) => p !== id);
      if (skateIn(c).length < 2) return finish(c);
      // It was their go: on with the game.
      if (k.turn === id) {
        const going = k.role === "set" ? skateSet(c, skateAfter(c, id)) : skateNextMatch(c);
        if (going) skateTell(c);
      } else if (k.setter === id && k.role === "match") {
        k.setter = skateAfter(c, id);
      }
    }
  };

  // --- Messages -----------------------------------------------------------------

  const handlers = {
    open(me, msg) {
      const mode = String(msg.mode ?? "");
      if (!(mode in MODES)) return;
      // `to`: a private challenge to one player (1 vs 1, they have to accept).
      const to = msg.to == null ? null : String(msg.to);
      if (busy(me.id)) return tell(me.id, { op: "error", text: "Ya estás en una competencia." });
      if (io.otherBusy?.(me.id)) return tell(me.id, { op: "error", text: "Terminá el duelo primero." });
      if (to !== null) {
        if (io.botName?.(to)) return tell(me.id, { op: "error", text: `${io.botName(to)} ahora no puede, está en otra.` });
        if (to === me.id || !io.players.has(to)) return tell(me.id, { op: "error", text: "Ese jugador ya no está." });
        if (busy(to) || io.otherBusy?.(to)) return tell(me.id, { op: "error", text: `${nameOf(to)} está en otra competencia.` });
      } else {
        const open = publicComp();
        if (open) return tell(me.id, { op: "error", text: open.phase === "lobby" ? "Ya hay una competencia armándose: sumate." : "Ya hay una competencia en curso." });
      }
      if (!Array.isArray(me.p)) return;
      if (now() - (lastOpen.get(me.id) ?? 0) < OPEN_GAP_MS) return tell(me.id, { op: "error", text: "Esperá un toque." });
      lastOpen.set(me.id, now());
      const c = {
        id: `c${now().toString(36)}${Math.floor(random() * 1e6).toString(36)}`,
        mode,
        host: me.id,
        phase: "lobby",
        players: [me.id],
        until: now() + LOBBY,
        timer: null,
        endTimer: null,
        tick: null,
        ...(to !== null ? { private: true, to } : {}),
      };
      live.set(c.id, c);
      c.timer = setTimeout(() => start(c), LOBBY);
      audience(c, lobbyMsg(c));
    },

    join(me, msg) {
      const c = live.get(String(msg.id ?? ""));
      if (!c || c.phase !== "lobby" || c.players.includes(me.id)) return;
      // A private challenge: only who was challenged, and accepting starts it.
      if (c.private && c.to !== me.id) return;
      if (c.players.length >= (c.private ? 2 : MAX_PLAYERS)) return tell(me.id, { op: "error", text: "Ya está completa." });
      if (io.otherBusy?.(me.id) || busy(me.id, c)) return tell(me.id, { op: "error", text: "Terminá el duelo primero." });
      c.players.push(me.id);
      if (c.private) return start(c);
      everyone(lobbyMsg(c));
    },

    /** Whoever called it starts it before the lobby's time is up. */
    go(me, msg) {
      const c = live.get(String(msg.id ?? ""));
      if (!c || c.phase !== "lobby" || c.host !== me.id) return;
      if (c.players.length < MIN_PLAYERS) return tell(me.id, { op: "error", text: "Esperá que se sume alguien." });
      start(c);
    },

    leave(me, msg) {
      const c = live.get(String(msg.id ?? ""));
      // (who was challenged says no: the challenge ends)
      if (c?.private && c.phase === "lobby" && c.to === me.id) return drop(c, me.id);
      if (!c || !c.players.includes(me.id)) return;
      drop(c, me.id);
      tell(me.id, { op: "out", id: c.id });
    },

    /** Carrera: "I went through pass number k". */
    ring(me, msg) {
      const c = live.get(String(msg.id ?? ""));
      if (!c || c.mode !== "race" || c.phase !== "live" || !c.players.includes(me.id)) return;
      const n = c.race.progress[me.id] ?? 0;
      if (n >= RACE_PASSES || Number(msg.k) !== n) return;
      const ring = ringOfPass(n);
      const reject = (text) => tell(me.id, { op: "rejected", id: c.id, k: n, text });
      if (!fresh(me) || Math.hypot(me.p[0] - ring.x, me.p[2] - ring.y) > RING_NEAR) return reject("no pasaste por el aro");
      const prev = n === 0 ? RACE_GRID[0] : ringOfPass(n - 1);
      const t = now();
      if (t - c.race.lastPass[me.id] < (Math.hypot(ring.x - prev.x, ring.y - prev.y) / MAX_SPEED) * 1000) return reject("demasiado rápido");
      c.race.progress[me.id] = n + 1;
      c.race.lastPass[me.id] = t;
      if (n + 1 === RACE_PASSES) {
        const place = c.race.finished.push({ id: me.id, ms: t - c.startAt });
        const secs = (t - c.startAt) / 1000;
        chat(`🏁 ${nameOf(me.id)} llegó ${place}º (${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, "0")}).`);

      }
      for (const id of c.players) tell(id, { op: "progress", id: c.id, progress: c.race.progress, finished: c.race.finished.map((f) => f.id) });
      // The podium's complete (or everyone's in): over.
      if (raceOver(c)) finish(c);
    },

    /** S.K.A.T.E: your go (`go`: which), landed with the trick's name or not. */
    skate(me, msg) {
      const c = live.get(String(msg.id ?? ""));
      if (!c || c.mode !== "skate" || !c.players.includes(me.id)) return;
      skateAttempt(c, me.id, msg);
    },

    /** Batalla de combos: a combo banked. */
    combo(me, msg) {
      const c = live.get(String(msg.id ?? ""));
      if (!c || c.mode !== "combo" || c.phase === "lobby" || !c.players.includes(me.id)) return;
      const t = now();
      if (t < c.startAt || t > c.endAt + LATE_MS) return tell(me.id, { op: "rejected", id: c.id, text: "fuera de tiempo" });
      if (t - (c.combo.lastCombo[me.id] ?? 0) < MIN_COMBO_GAP_MS) return tell(me.id, { op: "rejected", id: c.id, text: "muy seguido" });
      const checked = checkCombo(msg);
      if ("error" in checked) return tell(me.id, { op: "rejected", id: c.id, text: checked.error });
      c.combo.lastCombo[me.id] = t;
      c.combo.scores[me.id] = (c.combo.scores[me.id] ?? 0) + checked.points;
      for (const id of c.players) tell(id, { op: "scores", id: c.id, scores: c.combo.scores });
    },
  };

  return {
    message(me, msg) {
      const handler = handlers[msg.op];
      if (typeof handler === "function") handler(me, msg);
    },
    leave(me) {
      lastOpen.delete(me.id);
      for (const c of [...live.values()]) if (c.players.includes(me.id) || (c.private && c.phase === "lobby" && c.to === me.id)) drop(c, me.id);
    },
    /** In a competition (or its lobby): no duels. */
    isBusy(id) {
      return busy(id);
    },
    /** What a player who just came in should know: a lobby to join, or who the zombies are. */
    hello(me) {
      const c = publicComp();
      if (!c) return;
      if (c.phase === "lobby") tell(me.id, lobbyMsg(c));
      else tell(me.id, { op: "start", id: c.id, mode: c.mode, players: roster(c), countdownMs: Math.max(0, c.startAt - now()), durationMs: Math.max(0, c.endAt - Math.max(now(), c.startAt)), in: false, ...(c.zombie ? { zombies: c.zombie.zombies } : {}), ...(c.skate ? { skate: skateState(c) } : {}) });
    },
    /** A finished competition, for prize claims: its winners' public tags. */
    result(id) {
      const r = results.get(id);
      return r && now() - r.at <= RESULT_KEEP_MS ? r : null;
    },
  };
}
