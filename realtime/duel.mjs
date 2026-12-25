/**
 * Duels: one player challenges another, the other accepts and is brought to
 * them, a countdown, then 30 seconds to score the most. The server owns the
 * whole thing: who's dueling, the clock, which combos count and who won.
 *
 * Players report each combo they bank (its tricks, base points and multiplier);
 * the server checks it against the rules the game scores by and adds it up
 * itself. A bail just loses that combo (it's never reported); the duel goes on.
 */

/** Seconds of countdown after accepting (the challenged player is moved meanwhile). */
export const DUEL_COUNTDOWN_MS = 4000;
export const DUEL_MS = 30_000;
/** Combos landed right at the bell still count if they arrive this late (network delay). */
const LATE_MS = 2000;
const INVITE_MS = 15_000;
const INVITE_GAP_MS = 3000;
/** Sanity limits for a reported combo. */
const MAX_PIECES = 80;
const MAX_PIECE_POINTS = 6000;
const MAX_COMBO_POINTS = 2_000_000;
/** Two combos can't be banked closer than this (each needs a landing and the line's grace). */
const MIN_COMBO_GAP_MS = 250;

/** Same as the game's trickFamily (lib/skate/score.ts): a trick without the stance it was done in. */
const STANCE_WORDS = /^(Switch|Fakie|Nollie) /;
export function trickFamily(name) {
  let family = name;
  while (STANCE_WORDS.test(family)) family = family.replace(STANCE_WORDS, "");
  return family === "Nollie" || family === "" ? "Ollie" : family;
}

/**
 * Checks a reported combo; returns its points, or a reason it doesn't count.
 * The multiplier can't be more than the number of different tricks in it, and
 * the points must be its base times its multiplier.
 */
export function checkCombo(msg) {
  const names = Array.isArray(msg.names) ? msg.names : null;
  if (!names || names.length === 0 || names.length > MAX_PIECES) return { error: "combo inválido" };
  if (!names.every((n) => typeof n === "string" && n.length > 0 && n.length <= 40)) return { error: "combo inválido" };
  const base = Number(msg.base);
  const multiplier = Number(msg.multiplier);
  if (!Number.isFinite(base) || base <= 0 || base > names.length * MAX_PIECE_POINTS) return { error: "puntos fuera de rango" };
  const families = new Set(names.map(trickFamily)).size;
  if (!Number.isInteger(multiplier) || multiplier < 1 || multiplier > Math.max(1, families)) return { error: "multiplicador inválido" };
  const points = Math.round(base * multiplier);
  if (points > MAX_COMBO_POINTS) return { error: "puntos fuera de rango" };
  return { points };
}

/**
 * @param {{ players: Map<string, any>, send: (ws: any, msg: object) => void, broadcast: (msg: object) => void, now?: () => number, otherBusy?: (id: string) => boolean }} io
 */
export function createDuels(io, timing = {}) {
  const now = io.now ?? Date.now;
  const COUNTDOWN = timing.countdownMs ?? DUEL_COUNTDOWN_MS;
  const LENGTH = timing.durationMs ?? DUEL_MS;
  const LATE = timing.lateMs ?? LATE_MS;
  /** @type {Map<string, { id: string, a: string, b: string, state: "invite" | "live" | "done", at: number, startAt: number, endAt: number, scores: Record<string, number>, lastCombo: Record<string, number>, timer: any }>} */
  const duels = new Map();
  /** player id → duel id */
  const busy = new Map();
  let nextId = 1;
  const lastInvite = new Map();

  const tell = (playerId, msg) => {
    const p = io.players.get(playerId);
    if (p) io.send(p.ws, { t: "duel", ...msg });
  };
  const nameOf = (id) => io.players.get(id)?.name ?? "Skater";

  const close = (duel) => {
    clearTimeout(duel.timer);
    duel.state = "done";
    duels.delete(duel.id);
    if (busy.get(duel.a) === duel.id) busy.delete(duel.a);
    if (busy.get(duel.b) === duel.id) busy.delete(duel.b);
  };

  const finish = (duel, forfeit = null) => {
    if (duel.state === "done") return;
    const wasLive = duel.state === "live";
    close(duel);
    if (!wasLive) return;
    const sa = duel.scores[duel.a] ?? 0;
    const sb = duel.scores[duel.b] ?? 0;
    // Whoever left loses; otherwise the higher score wins.
    const winner = forfeit ? (forfeit === duel.a ? duel.b : duel.a) : sa === sb ? null : sa > sb ? duel.a : duel.b;
    for (const [me, rival] of [
      [duel.a, duel.b],
      [duel.b, duel.a],
    ]) {
      tell(me, {
        op: "result",
        id: duel.id,
        mine: duel.scores[me] ?? 0,
        theirs: duel.scores[rival] ?? 0,
        outcome: winner === null ? "draw" : winner === me ? "win" : "lose",
        forfeit: forfeit !== null,
      });
    }
    const fmt = (n) => Math.round(n).toLocaleString("es-AR");
    const text =
      winner === null
        ? `Duelo empatado: ${nameOf(duel.a)} y ${nameOf(duel.b)}, ${fmt(sa)} a ${fmt(sb)}.`
        : forfeit
          ? `${nameOf(winner)} gana el duelo: ${nameOf(forfeit)} se fue.`
          : `${nameOf(winner)} le ganó el duelo a ${nameOf(winner === duel.a ? duel.b : duel.a)}: ${fmt(Math.max(sa, sb))} a ${fmt(Math.min(sa, sb))}.`;
    io.broadcast({ t: "chat", system: true, text });
  };

  const handlers = {
    invite(me, msg) {
      const to = String(msg.to ?? "");
      const target = io.players.get(to);
      const bot = io.botName?.(to);
      if (bot) return tell(me.id, { op: "error", text: `${bot} ahora no puede, está en otra.` });
      if (!target || to === me.id) return tell(me.id, { op: "error", text: "Ese jugador ya no está." });
      if (busy.has(me.id)) return tell(me.id, { op: "error", text: "Ya estás en un duelo." });
      if (busy.has(to)) return tell(me.id, { op: "error", text: `${target.name} ya está en un duelo.` });
      // (a group competition counts as busy too)
      if (io.otherBusy?.(me.id)) return tell(me.id, { op: "error", text: "Estás en una competencia." });
      if (io.otherBusy?.(to)) return tell(me.id, { op: "error", text: `${target.name} está en una competencia.` });
      if (now() - (lastInvite.get(me.id) ?? 0) < INVITE_GAP_MS) return;
      lastInvite.set(me.id, now());
      const duel = { id: `d${nextId++}`, a: me.id, b: to, state: "invite", at: now(), startAt: 0, endAt: 0, scores: {}, lastCombo: {}, timer: null };
      duels.set(duel.id, duel);
      busy.set(me.id, duel.id);
      busy.set(to, duel.id);
      duel.timer = setTimeout(() => {
        if (duel.state !== "invite") return;
        close(duel);
        tell(duel.a, { op: "expired", id: duel.id });
        tell(duel.b, { op: "expired", id: duel.id });
      }, INVITE_MS);
      tell(me.id, { op: "pending", id: duel.id, to, name: target.name, ms: INVITE_MS });
      tell(to, { op: "invited", id: duel.id, from: me.id, name: me.name, ms: INVITE_MS });
    },

    accept(me, msg) {
      const duel = duels.get(String(msg.id ?? ""));
      if (!duel || duel.state !== "invite" || duel.b !== me.id) return;
      if (io.otherBusy?.(duel.a) || io.otherBusy?.(duel.b)) {
        close(duel);
        tell(duel.a, { op: "cancelled", id: duel.id, name: nameOf(duel.b) });
        tell(duel.b, { op: "closed", id: duel.id });
        return;
      }
      clearTimeout(duel.timer);
      duel.state = "live";
      duel.startAt = now() + COUNTDOWN;
      duel.endAt = duel.startAt + LENGTH;
      duel.scores = { [duel.a]: 0, [duel.b]: 0 };
      const challenger = io.players.get(duel.a);
      // The challenged player goes to where the challenger is now.
      const spot = Array.isArray(challenger?.p) ? challenger.p.slice(0, 7) : null;
      const start = { op: "start", id: duel.id, countdownMs: COUNTDOWN, durationMs: LENGTH };
      tell(duel.a, { ...start, rival: { id: duel.b, name: nameOf(duel.b) } });
      tell(duel.b, { ...start, rival: { id: duel.a, name: nameOf(duel.a) }, spot });
      io.broadcast({ t: "chat", system: true, text: `¡Duelo! ${nameOf(duel.a)} contra ${nameOf(duel.b)}, ${Math.round(LENGTH / 1000)} segundos.` });
      duel.timer = setTimeout(() => finish(duel), COUNTDOWN + LENGTH + LATE);
    },

    decline(me, msg) {
      const duel = duels.get(String(msg.id ?? ""));
      if (!duel || duel.state !== "invite" || (duel.b !== me.id && duel.a !== me.id)) return;
      close(duel);
      const other = duel.a === me.id ? duel.b : duel.a;
      tell(other, { op: duel.a === me.id ? "cancelled" : "declined", id: duel.id, name: me.name });
      tell(me.id, { op: "closed", id: duel.id });
    },

    combo(me, msg) {
      const duel = duels.get(busy.get(me.id) ?? "");
      if (!duel || duel.state !== "live" || duel.id !== String(msg.id ?? "")) return;
      const t = now();
      if (t < duel.startAt || t > duel.endAt + LATE) return tell(me.id, { op: "rejected", id: duel.id, text: "fuera de tiempo" });
      if (t - (duel.lastCombo[me.id] ?? 0) < MIN_COMBO_GAP_MS) return tell(me.id, { op: "rejected", id: duel.id, text: "muy seguido" });
      const checked = checkCombo(msg);
      if ("error" in checked) return tell(me.id, { op: "rejected", id: duel.id, text: checked.error });
      duel.lastCombo[me.id] = t;
      duel.scores[me.id] = (duel.scores[me.id] ?? 0) + checked.points;
      for (const [who, rival] of [
        [duel.a, duel.b],
        [duel.b, duel.a],
      ]) {
        tell(who, { op: "score", id: duel.id, mine: duel.scores[who] ?? 0, theirs: duel.scores[rival] ?? 0 });
      }
    },
  };

  return {
    /** A `{ t: "duel", op, … }` message from a player. */
    message(me, msg) {
      const handler = handlers[msg.op];
      if (typeof handler === "function") handler(me, msg);
    },
    /** In a duel or an invite to one. */
    isBusy(id) {
      return busy.has(id);
    },
    /** A player left: their invite goes, and a duel they were in is lost. */
    leave(me) {
      const duel = duels.get(busy.get(me.id) ?? "");
      if (!duel) return;
      if (duel.state === "live") {
        finish(duel, me.id);
        return;
      }
      close(duel);
      tell(duel.a === me.id ? duel.b : duel.a, { op: "cancelled", id: duel.id, name: me.name });
    },
  };
}
