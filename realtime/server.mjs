/**
 * SESH live server: who's in the park right now, where they ride, what they
 * say, and the graffiti they paint as it happens. One room (the park); it keeps
 * nothing on disk (graffiti, wear and coins live in the game's own database).
 *
 * Deployed on Render (see render.yaml); locally `node realtime/server.mjs`
 * listens on 2567 and the game's dev server proxies /mp to it.
 */
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { createBots, loadLines } from "./bots.mjs";
import { createComps } from "./comp.mjs";
import { createDuels } from "./duel.mjs";
import { createMutes, loadModeration } from "./mutes.mjs";
import { censor, cleanName } from "./profanity.mjs";
import { createSesh } from "./sesh.mjs";
import { packStates } from "./state-codec.mjs";

const PORT = Number(process.env.PORT ?? 2567);
const MAX_PLAYERS = Number(process.env.MAX_PLAYERS ?? 32);
// Comma-separated; `*` matches anything inside a host (https://*.vercel.app). Empty: any origin.
const ORIGINS = (process.env.ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean)
  .map((o) => new RegExp(`^${o.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*")}$`));

const CHARACTERS = new Set(["ardilla", "rata", "gato", "cucaracha", "gato_bru", "gato_persia", "gato_brunito", "gato_garfield", "gato_vaca"]);
const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^[\w-]{4,64}$/;
const STATE_LEN = 32;
const CHAT_MAX = 120;
const CHAT_GAP_MS = 700;

/** Same as the game's server: what others see instead of a player's private id. */
const authorTag = (player) => createHash("sha256").update(player).digest("hex").slice(0, 16);

const cleanText = (value, max) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

const ART = /^[\w-]{1,32}$/;
/** What they wear: "g=fit:x,r=fit:y,…" (the game checks each piece; here only its shape). */
const FIT = /^([grpz]=fit:[a-z0-9-]{1,32})(,[grpz]=fit:[a-z0-9-]{1,32}){0,3}$/;
/** The prize boards' outlines (the game's lib/legacy/types.ts BOARD_SHAPES). */
const SHAPES = new Set(["vieja", "setentera"]);
const cleanLook = (msg) => ({
  // A name with an insult isn't shown: they ride as "Skater".
  name: cleanName(cleanText(msg.name, 16)) || "Skater",
  // The board's drawings: shown to others only when public (`art` changes whenever they do; the
  // drawings themselves come from the game's server).
  pub: msg.pub === true,
  art: ART.test(String(msg.art ?? "")) ? String(msg.art) : "",
  fit: FIT.test(String(msg.fit ?? "")) ? String(msg.fit) : "",
  // Level from prestige (only for show).
  lvl: Math.min(999, Math.max(1, Math.floor(Number(msg.lvl) || 1))),
  char: CHARACTERS.has(msg.char) ? msg.char : "ardilla",
  board: {
    deck: HEX.test(msg.board?.deck) ? msg.board.deck : "#f0662a",
    grip: HEX.test(msg.board?.grip) ? msg.board.grip : "#34303e",
    wheels: HEX.test(msg.board?.wheels) ? msg.board.wheels : "#f8f0d0",
    trucks: HEX.test(msg.board?.trucks) ? msg.board.trucks : "#a8b0c8",
    // (the deck's outline: some prize boards have their own)
    ...(SHAPES.has(msg.board?.shape) ? { shape: msg.board.shape } : {}),
  },
});

/** Same cap as the game's server: no combo is worth more (keeps typos and fakes out of the ranking). */
const MAX_COMBO = 2_000_000;
const cleanBest = (value) => Math.min(MAX_COMBO, Math.max(0, Math.round(Number(value) || 0)));
/** Voice signalling (offers, answers, network candidates) per player per second. */
const RTC_BUDGET = 120;
const RTC_MAX = 16 * 1024;

/** @type {Map<string, { ws: import("ws").WebSocket, id: string, tag: string, name: string, char: string, board: object, p: number[] | null, best: number, voice: boolean, chatAt: number, alive: boolean, budget: number, rtcBudget: number }>} */
const players = new Map();
let nextId = 1;

const send = (ws, msg) => {
  if (ws.readyState === ws.OPEN) ws.send(typeof msg === "string" ? msg : JSON.stringify(msg));
};
const broadcast = (msg, except) => {
  const data = JSON.stringify(msg);
  for (const p of players.values()) if (p.id !== except) send(p.ws, data);
};
/**
 * Where everyone rides goes out once per tick, packed (state-codec.mjs), to the games that can read it
 * ("bin" in hello): only the states that changed since that player last got one, and fewer of them the
 * further away the rider is (whoever is watching gets everyone at full rate). Older games get each
 * state as it comes, as JSON, as before.
 */
const TICK_MS = 100;
/** Ticks between two states of a rider this far away (game units: 15 = 1 m), and of one not on screen. */
const NEAR = 300;
const MID = 600;
const EVERY = { near: 1, mid: 2, far: 4, hidden: 10 };
/** A rider standing still sends the same state: it goes out again this often (ticks), so the games don't drop them as gone. */
const KEEP = 30;
const VISIBLE = 32;
let tick = 0;
const shownAt = (p) => (Array.isArray(p.p) && (Number(p.p[17]) & VISIBLE) !== 0 ? p.p : null);
function every(to, from) {
  const fp = shownAt(from);
  if (!fp) return EVERY.hidden;
  const tp = shownAt(to);
  if (!tp) return EVERY.near;
  const d = Math.hypot(fp[0] - tp[0], fp[2] - tp[2]);
  return d < NEAR ? EVERY.near : d < MID ? EVERY.mid : EVERY.far;
}
function flushStates() {
  tick += 1;
  bots.tick();
  for (const to of players.values()) {
    if (!to.bin || to.ws.readyState !== to.ws.OPEN) continue;
    const out = [];
    for (const from of everyone()) {
      if (from.id === to.id || !from.p) continue;
      const sent = to.sent.get(from.id);
      if (sent && sent.seq === from.seq && tick - sent.tick < KEEP) continue;
      if (sent && tick - sent.tick < every(to, from)) continue;
      to.sent.set(from.id, { seq: from.seq, tick });
      out.push({ n: from.num, p: from.p });
    }
    if (out.length) to.ws.send(packStates(out));
  }
}
setInterval(flushStates, TICK_MS);

/**
 * The bots (bots.mjs): a few riders who come and go like players, skating lines recorded for the home
 * screen. On in Render (or with BOTS=1); BOTS=0 turns them off. The lines come from GAME_URL. BOTS_ALWAYS=1:
 * all of them on all the time (to try them out).
 */
const BOTS_ON = process.env.BOTS === "1" || (process.env.BOTS !== "0" && Boolean(process.env.RENDER));
const GAME_URL = process.env.GAME_URL ?? "https://seshplay.com";
const bots = createBots({
  newId: () => nextId++,
  join: (bot) => broadcast({ t: "join", ...publicPlayer(bot) }),
  leave: (bot) => {
    for (const p of players.values()) p.sent.delete(bot.id);
    broadcast({ t: "leave", id: bot.id });
  },
  state: (bot) => {
    let legacy = null;
    for (const p of players.values()) if (!p.bin) send(p.ws, (legacy ??= JSON.stringify({ t: "s", id: bot.id, p: bot.p })));
  },
  photo: (bot) => broadcast({ t: "photo", id: bot.id }),
}, { always: process.env.BOTS_ALWAYS === "1" });
/** Players and bots: who the others see. */
function* everyone() {
  yield* players.values();
  yield* bots.online.values();
}
if (BOTS_ON) {
  const load = async () => {
    const lines = await loadLines(GAME_URL);
    if (lines.length) bots.setClips(lines);
    console.log(`bots: ${lines.length} lines from ${GAME_URL}`);
  };
  void load();
  setInterval(load, 6 * 60 * 60_000);
}

/**
 * Crews (the game's server keeps who's in them): members online share a key, which only members are
 * given, and with it a private chat; voice set to "crew only" is heard (and seen as on) only by them.
 */
/** Names given by a moderator in place of the player's own (public tag -> name), from the game's /admin. */
let forcedNames = new Map();
/** The name others see: the moderator's, if they gave one. */
const nameOf = (tag, own) => forcedNames.get(tag) ?? own;
/** New names from /admin: whoever's in gets theirs now, and is told. */
function setForcedNames(names) {
  const before = forcedNames;
  forcedNames = names;
  for (const p of players.values()) {
    const forced = names.get(p.tag);
    if (!forced || forced === before.get(p.tag)) continue;
    p.name = forced;
    send(p.ws, { t: "rename", name: forced });
    send(p.ws, { t: "chat", system: true, text: `Un moderador cambió tu nombre a ${forced}.` });
    broadcast({ t: "look", id: p.id, name: p.name, char: p.char, board: p.board, lvl: p.lvl, pub: p.pub, art: p.art, fit: p.fit }, p.id);
  }
}
/** Kept out of the chat or the park from the game's /admin (mutes.mjs), asked every minute; MUTES=0 turns it off (tests). */
const mutes = createMutes();
const MUTED_TEXT = "Estás silenciado en el chat por los reportes de otros jugadores.";
if (process.env.MUTES !== "0") {
  const load = async () => {
    const got = await loadModeration(GAME_URL);
    if (!got) return;
    mutes.set(got.mutes);
    setForcedNames(got.names);
    // (banned while in: out, as if the park were full)
    for (const p of players.values()) {
      if (!mutes.banned(p.tag, p.ip)) continue;
      send(p.ws, { t: "full" });
      p.ws.close(4001, "full");
    }
  };
  void load();
  setInterval(load, 60_000);
}
/** Out of the chat: only they're told (their line goes nowhere). */
const mutedChat = (me) => {
  if (!mutes.muted(me.tag, me.ip)) return false;
  send(me.ws, { t: "chat", system: true, text: MUTED_TEXT });
  return true;
};

const CREW_KEY = /^[\w-]{20,40}$/;
const sameCrew = (a, b) => a.crew !== "" && a.crew === b.crew;
/** Does `viewer` see `p`'s voice as on? */
const voiceFor = (p, viewer) => p.voice && (!p.voiceCrew || sameCrew(p, viewer));
/** Everyone sees `p`'s voice as it is for them. */
function announceVoice(p) {
  for (const q of players.values()) if (q.id !== p.id) send(q.ws, { t: "voice", id: p.id, on: voiceFor(p, q) });
}
/** `p` sees everyone's voice as it is for them (after their crew changed). */
function voicesFor(p) {
  for (const q of players.values()) if (q.id !== p.id && q.voiceCrew) send(p.ws, { t: "voice", id: q.id, on: voiceFor(q, p) });
}
function crewMessage(me, msg) {
  const now = Date.now();
  switch (msg.t) {
    case "crew": {
      const key = typeof msg.key === "string" && CREW_KEY.test(msg.key) ? msg.key : "";
      if (key === me.crew) return;
      me.crew = key;
      if (me.voiceCrew) announceVoice(me);
      voicesFor(me);
      return;
    }
    case "cchat": {
      const text = censor(cleanText(msg.text, CHAT_MAX));
      if (!text || !me.crew || now - me.chatAt < CHAT_GAP_MS) return;
      me.chatAt = now;
      if (mutedChat(me)) return;
      for (const q of players.values()) if (sameCrew(q, me)) send(q.ws, { t: "cchat", id: me.id, tag: me.tag, name: me.name, text });
      return;
    }
    case "cinvite": {
      // (only a nudge: the invitation itself is on the game's server)
      const to = players.get(String(msg.to ?? ""));
      if (!to || to.id === me.id || !me.crew || now - me.inviteAt < 1500) return;
      // (its own clock: inviting also sends the crew a "look again", which used to swallow this)
      me.inviteAt = now;
      send(to.ws, { t: "cinvite", from: me.id, name: me.name });
      return;
    }
    case "cup": {
      // Someone came or went: the others look the crew up again.
      const key = typeof msg.key === "string" && CREW_KEY.test(msg.key) ? msg.key : "";
      if (!key || now - me.crewAt < 1500) return;
      me.crewAt = now;
      for (const q of players.values()) if (q.id !== me.id && q.crew === key) send(q.ws, { t: "cup" });
      return;
    }
  }
}

const publicPlayer = (p) => ({ id: p.id, tag: p.tag, name: p.name, char: p.char, board: p.board, lvl: p.lvl, pub: p.pub, art: p.art, fit: p.fit, p: p.p, best: p.best, voice: p.voice });

/** The best skater online: biggest combo; on a tie, who got there first (joined earlier) keeps it. */
const leader = () => {
  let top = null;
  for (const p of players.values()) if (p.best > 0 && (!top || p.best > top.best)) top = p;
  return top;
};

// (DUEL_MS / DUEL_COUNTDOWN_MS only shorten a duel for testing)
const duels = createDuels(
  { players, send, broadcast, otherBusy: (id) => comps.isBusy(id) || sesh.isBusy(id), botName: (id) => bots.online.get(id)?.name },
  { durationMs: Number(process.env.DUEL_MS) || undefined, countdownMs: Number(process.env.DUEL_COUNTDOWN_MS) || undefined },
);
// (COMP_* only shorten competitions for testing)
const env = (name) => Number(process.env[name]) || undefined;
const comps = createComps(
  { players, send, broadcast, otherBusy: (id) => duels.isBusy(id) || sesh.isBusy(id), botName: (id) => bots.online.get(id)?.name },
  { lobbyMs: env("COMP_LOBBY_MS"), countdownMs: env("COMP_COUNTDOWN_MS"), raceMs: env("COMP_RACE_MS"), zombieMs: env("COMP_ZOMBIE_MS"), comboMs: env("COMP_COMBO_MS"), skateMs: env("COMP_SKATE_MS"), skateTurnMs: env("COMP_SKATE_TURN_MS"), tailMs: env("COMP_TAIL_MS") },
);

/**
 * The SESH (sesh.mjs): the park's event on its days, or started by a host. A host's token is the game's (its /admin), and the game's
 * server says whose it is. SESH_* only shorten it for testing; SESH_AUTO=0 keeps the schedule out (tests).
 */
const sesh = createSesh(
  {
    players,
    send,
    broadcast: (msg) => broadcast(msg),
    otherBusy: (id) => duels.isBusy(id) || comps.isBusy(id),
    clean: (text) => censor(text),
    // (in the park, not just watching nor with the game in the background: it stops telling where it is)
    canRide: (p) => shownAt(p) !== null && Date.now() - (p.pAt ?? 0) < 8000,
    look: (p) => ({ char: p.char, fit: p.fit, board: p.board, pub: p.pub }),
    verifyHost: async (token) => {
      try {
        const res = await fetch(`${GAME_URL}/api/admin/host?token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(8000), headers: { "user-agent": "sesh-realtime" } });
        if (!res.ok) return null;
        const body = await res.json();
        return body?.ok === true ? String(body.name ?? "Host").slice(0, 24) : null;
      } catch {
        return null;
      }
    },
  },
  { seshMs: env("SESH_MS"), turnMs: env("SESH_TURN_MS"), countdownMs: env("SESH_COUNTDOWN_MS"), readyMs: env("SESH_READY_MS"), pauseMs: env("SESH_PAUSE_MS"), waitMs: env("SESH_WAIT_MS"), openMs: env("SESH_OPEN_MS"), auto: process.env.SESH_AUTO !== "0" },
);
setInterval(() => sesh.tick(), 250);

/**
 * Private messages between two players. The first one is a request: it only
 * reaches the other as "X wants to talk to you" with that line, and nothing
 * more goes through until they accept. Either can end it (and leaving the park
 * does too). Nothing is kept.
 */
const dmKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
/** Accepted conversations. */
const dmOpen = new Set();
/** Requests waiting for an answer: key -> who asked. */
const dmAsked = new Map();
function directMessage(me, msg) {
  const other = players.get(String(msg.to ?? msg.from ?? ""));
  if (!other || other.id === me.id) return;
  const key = dmKey(me.id, other.id);
  switch (msg.op) {
    case "text": {
      const text = censor(cleanText(msg.text, CHAT_MAX));
      const now = Date.now();
      if (!text || now - me.chatAt < CHAT_GAP_MS) return;
      me.chatAt = now;
      if (mutedChat(me)) return;
      if (dmOpen.has(key)) {
        send(other.ws, { t: "dm", op: "text", from: me.id, name: me.name, text });
        return;
      }
      // Not accepted yet: this line is the request (only one at a time).
      if (dmAsked.has(key)) return send(me.ws, { t: "dm", op: "pending", to: other.id });
      dmAsked.set(key, me.id);
      send(other.ws, { t: "dm", op: "ask", from: me.id, name: me.name, text });
      return;
    }
    case "accept": {
      if (dmAsked.get(key) !== other.id) return;
      dmAsked.delete(key);
      dmOpen.add(key);
      send(other.ws, { t: "dm", op: "accepted", from: me.id, name: me.name });
      return;
    }
    case "decline":
    case "close": {
      const asked = dmAsked.get(key);
      dmAsked.delete(key);
      const was = dmOpen.delete(key);
      if (was || asked === other.id) send(other.ws, { t: "dm", op: msg.op === "decline" && !was ? "declined" : "closed", from: me.id, name: me.name });
      return;
    }
  }
}
function dmLeave(me) {
  for (const key of [...dmOpen, ...dmAsked.keys()]) {
    const [a, b] = key.split("|");
    if (a !== me.id && b !== me.id) continue;
    dmOpen.delete(key);
    dmAsked.delete(key);
    const other = players.get(a === me.id ? b : a);
    if (other) send(other.ws, { t: "dm", op: "closed", from: me.id, name: me.name });
  }
}

const http = createServer((req, res) => {
  if (req.url === "/" || req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ ok: true, players: players.size + bots.online.size }));
    return;
  }
  // A finished competition's winners (public tags), for the game's server to check a prestige claim.
  const comp = /^\/comp\/([\w-]{1,40})$/.exec(req.url ?? "");
  if (comp && req.method === "GET") {
    const result = comps.result(comp[1]);
    res.writeHead(result ? 200 : 404, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(result ?? { error: "no existe" }));
    return;
  }
  // A finished sesh's podium (public tags and looks), for the game's server to check whose picture it's sent.
  const event = /^\/sesh\/([\w-]{1,40})$/.exec(req.url ?? "");
  if (event && req.method === "GET") {
    const result = sesh.podium(event[1]);
    res.writeHead(result ? 200 : 404, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(result ?? { error: "no existe" }));
    return;
  }
  res.writeHead(404);
  res.end();
});

const wss = new WebSocketServer({
  server: http,
  maxPayload: 256 * 1024,
  verifyClient: ({ origin }) => ORIGINS.length === 0 || ORIGINS.some((re) => re.test(origin ?? "")),
});

/** Where it comes from (Render passes it on in x-forwarded-for), for mutes.mjs only. */
const ipOf = (req) => String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim() || req.socket.remoteAddress || "";

wss.on("connection", (ws, req) => {
  const ip = ipOf(req);
  if (players.size >= MAX_PLAYERS) {
    send(ws, { t: "full" });
    ws.close(4001, "full");
    return;
  }
  /** @type {ReturnType<typeof players.get> | null} */
  let me = null;
  const hello = setTimeout(() => ws.close(4000, "hello"), 8000);

  ws.on("pong", () => {
    if (me) me.alive = true;
  });

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;

    if (!me) {
      if (msg.t !== "hello" || !ID.test(String(msg.player ?? ""))) return;
      clearTimeout(hello);
      const tag = authorTag(msg.player);
      // (banned from /admin: told the park is full, like the game shows it)
      if (mutes.banned(tag, ip)) {
        send(ws, { t: "full" });
        ws.close(4001, "full");
        return;
      }
      mutes.seen(tag, ip);
      me = {
        ws,
        id: `s${nextId++}`,
        tag,
        ip,
        ...cleanLook(msg),
        p: null,
        best: cleanBest(msg.best),
        voice: false,
        voiceCrew: false,
        // (packed states, once per tick: see flushStates)
        bin: Array.isArray(msg.caps) && msg.caps.includes("bin"),
        num: nextId - 1,
        seq: 0,
        sent: new Map(),
        crew: typeof msg.crew === "string" && CREW_KEY.test(msg.crew) ? msg.crew : "",
        crewAt: 0,
        inviteAt: 0,
        waveAt: 0,
        chatAt: 0,
        alive: true,
        budget: 40,
        rtcBudget: RTC_BUDGET,
      };
      // `features`: what this server can do that older ones couldn't (the game hides what isn't there).
      send(ws, { t: "welcome", id: me.id, players: [...everyone()].map((p) => ({ ...publicPlayer(p), voice: p.bot ? false : voiceFor(p, me) })), features: ["dm", "challenge", "art", "skate", "crew", "bin", "wave", "sesh"] });
      // (renamed from /admin: that name, and they're told)
      const forced = forcedNames.get(tag);
      if (forced) {
        me.name = forced;
        send(ws, { t: "rename", name: forced });
      }
      players.set(me.id, me);
      broadcast({ t: "join", ...publicPlayer(me) }, me.id);
      comps.hello(me);
      sesh.hello(me);
      return;
    }

    switch (msg.t) {
      case "s": {
        // Where you ride, ~12 times a second (refilled once a second, so a runaway client gets cut off).
        if (me.budget <= 0 || !Array.isArray(msg.p) || msg.p.length > STATE_LEN) return;
        if (!msg.p.every((v) => typeof v === "number" && Number.isFinite(v))) return;
        me.budget -= 1;
        me.pAt = Date.now();
        // (standing still sends the same state over and over: only a new one goes out packed)
        const key = msg.p.join(",");
        if (key !== me.pKey) me.seq += 1;
        me.pKey = key;
        me.p = msg.p;
        // (older games: each state as it comes; the rest get it packed at the next tick)
        let legacy = null;
        for (const p of players.values()) if (p.id !== me.id && !p.bin) send(p.ws, (legacy ??= JSON.stringify({ t: "s", id: me.id, p: msg.p })));
        return;
      }
      case "look": {
        Object.assign(me, cleanLook(msg));
        me.name = nameOf(me.tag, me.name);
        broadcast({ t: "look", id: me.id, name: me.name, char: me.char, board: me.board, lvl: me.lvl, pub: me.pub, art: me.art, fit: me.fit }, me.id);
        return;
      }
      case "chat": {
        const text = censor(cleanText(msg.text, CHAT_MAX));
        const now = Date.now();
        if (!text || now - me.chatAt < CHAT_GAP_MS) return;
        me.chatAt = now;
        if (mutedChat(me)) return;
        broadcast({ t: "chat", id: me.id, text });
        return;
      }
      case "stroke": {
        const k = msg.stroke;
        if (!k || !ID.test(String(k.id ?? "")) || !Array.isArray(k.pts)) return;
        broadcast({ t: "stroke", stroke: { ...k, author: me.tag } }, me.id);
        return;
      }
      case "erase": {
        if (!Array.isArray(msg.ids)) return;
        const ids = msg.ids.slice(0, 500).map(String);
        if (ids.length) broadcast({ t: "erase", ids, by: me.tag }, me.id);
        return;
      }
      case "best": {
        // Your best combo (`banked`: you just landed it, rather than your profile loading).
        const best = cleanBest(msg.v);
        // A new session: your best starts over (the week's best is kept by the game's server).
        if (msg.reset === true) {
          if (best === me.best) return;
          me.best = best;
          broadcast({ t: "best", id: me.id, best });
          return;
        }
        if (best <= me.best) return;
        const before = leader();
        me.best = best;
        broadcast({ t: "best", id: me.id, best });
        if (msg.banked === true && before && before.id !== me.id && leader()?.id === me.id) {
          broadcast({ t: "chat", system: true, text: `Wooo! ${me.name} es ahora el mejor del park!` });
        }
        return;
      }
      case "voice": {
        me.voice = msg.on === true;
        me.voiceCrew = me.voice && msg.crew === true && me.crew !== "";
        announceVoice(me);
        return;
      }
      case "crew":
      case "cchat":
      case "cinvite":
      case "cup":
        crewMessage(me, msg);
        return;
      case "photo": {
        // They took a photo: the others see the flash.
        const now = Date.now();
        if (now - (me.photoAt ?? 0) < 3000) return;
        me.photoAt = now;
        broadcast({ t: "photo", id: me.id }, me.id);
        return;
      }
      case "wave": {
        // A hello to one player (a tap on them).
        const to = players.get(String(msg.to ?? ""));
        const now = Date.now();
        if (bots.isBot(String(msg.to ?? "")) && now - me.waveAt >= 2000) {
          me.waveAt = now;
          bots.waved(String(msg.to), (bot) => send(me.ws, { t: "wave", from: bot.id }));
          return;
        }
        if (!to || to.id === me.id || now - me.waveAt < 2000) return;
        me.waveAt = now;
        send(to.ws, { t: "wave", from: me.id });
        return;
      }
      case "dm":
        directMessage(me, msg);
        return;
      case "duel":
        duels.message(me, msg);
        return;
      case "comp":
        comps.message(me, msg);
        return;
      case "sesh":
        void sesh.message(me, msg);
        return;
      case "rtc": {
        // Voice is peer to peer; this only passes the handshake between two players who both have it on.
        const to = players.get(String(msg.to ?? ""));
        if (!to || !voiceFor(me, to) || !voiceFor(to, me) || me.rtcBudget <= 0 || !msg.data || typeof msg.data !== "object") return;
        const data = JSON.stringify(msg.data);
        if (data.length > RTC_MAX) return;
        me.rtcBudget -= 1;
        send(to.ws, `{"t":"rtc","from":${JSON.stringify(me.id)},"data":${data}}`);
        return;
      }
    }
  });

  ws.on("close", () => {
    clearTimeout(hello);
    if (!me) return;
    duels.leave(me);
    dmLeave(me);
    players.delete(me.id);
    for (const p of players.values()) p.sent.delete(me.id);
    comps.leave(me);
    broadcast({ t: "leave", id: me.id });
  });
  ws.on("error", () => ws.terminate());
});

// Drop connections that stopped answering, and refill each player's message budget.
setInterval(() => {
  for (const p of players.values()) {
    if (!p.alive) {
      p.ws.terminate();
      continue;
    }
    p.alive = false;
    p.ws.ping();
  }
}, 25_000);
setInterval(() => {
  for (const p of players.values()) {
    p.budget = 40;
    p.rtcBudget = RTC_BUDGET;
  }
}, 1000);

// Render's free plan sleeps a service after 15 minutes without visits, which drops everyone
// and makes the next player wait ~1 min. Visiting our own public address every 10 minutes
// counts as a visit. Render sets RENDER_EXTERNAL_URL; KEEP_AWAKE=0 turns this off.
const SELF_URL = process.env.KEEP_AWAKE_URL ?? process.env.RENDER_EXTERNAL_URL;
const KEEP_AWAKE_MS = 10 * 60_000;
if (SELF_URL && process.env.KEEP_AWAKE !== "0") {
  const healthUrl = `${SELF_URL.replace(/\/$/, "")}/health`;
  setInterval(async () => {
    try {
      const res = await fetch(healthUrl, { signal: AbortSignal.timeout(20_000), headers: { "user-agent": "sesh-keep-awake" } });
      if (!res.ok) console.warn(`keep-awake: ${healthUrl} -> ${res.status}`);
    } catch (error) {
      console.warn(`keep-awake: ${healthUrl} failed`, error instanceof Error ? error.message : error);
    }
  }, KEEP_AWAKE_MS);
}

http.listen(PORT, () =>
  console.log(`SESH live server on :${PORT}${ORIGINS.length ? "" : " (any origin)"}${SELF_URL ? `, keep-awake ${SELF_URL}` : ""}`),
);
