/**
 * Load test for the live server: `node load-test.mjs [bots] [seconds] [legacy]` (default 40 bots, 30 s).
 * Starts its own server, then each bot rides like the game does: a full state (encodeState's 28 numbers)
 * ~12 times a second while it moves round the park, a chat line now and then, half of them in a crew.
 * `legacy`: bots that don't read packed states (as older games), for comparison.
 * Reports who got in, the delay from one bot's state to another's screen, the server's CPU and memory,
 * and the traffic each player receives (with ~60 bytes of WebSocket/TCP/IP headers per message).
 * budget-check.mjs runs it in CI with a byte budget.
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { unpackStates } from "./state-codec.mjs";

/** Headers on each message on the wire (WebSocket frame, TCP/IP), roughly. */
export const OVERHEAD = 60;
const W = 1330;
const H = 590;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

export async function loadTest({ bots = 40, seconds = 30, legacy = false, port = 2650, max } = {}) {
  const server = spawn(process.execPath, ["server.mjs"], {
    cwd: fileURLToPath(new URL(".", import.meta.url)),
    env: { ...process.env, PORT: String(port), KEEP_AWAKE: "0", MAX_PLAYERS: String(max ?? bots + 5) },
    stdio: "ignore",
  });
  await wait(800);
  const sample = () => {
    const stat = readFileSync(`/proc/${server.pid}/stat`, "utf8").split(") ")[1].split(" ");
    return { cpu: (Number(stat[11]) + Number(stat[12])) / 100, rss: (Number(readFileSync(`/proc/${server.pid}/statm`, "utf8").split(" ")[1]) * 4096) / 1e6 };
  };
  const KEY = "load-crew-key-aaaaaaaaaaaa";
  let refused = 0;
  const delays = [];
  let measuring = false;
  const stats = { bytes: 0, msgs: 0 };
  const bot = (i) =>
    new Promise((res) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`);
      ws.binaryType = "arraybuffer";
      const b = { ws, i, ok: false, x: Math.random() * W, y: Math.random() * H, a: Math.random() * 6.28 };
      const seen = (p) => {
        if (i === 0 && measuring) delays.push((((Date.now() % 100000) - p[16]) + 100000) % 100000);
      };
      ws.onmessage = (e) => {
        const bin = e.data instanceof ArrayBuffer;
        if (measuring) {
          stats.bytes += (bin ? e.data.byteLength : Buffer.byteLength(String(e.data))) + OVERHEAD;
          stats.msgs += 1;
        }
        if (bin) {
          for (const s of unpackStates(e.data) ?? []) seen(s.p);
          return;
        }
        const m = JSON.parse(String(e.data));
        if (m.t === "welcome") {
          b.ok = true;
          res(b);
        } else if (m.t === "full") {
          refused += 1;
          res(b);
        } else if (m.t === "s" && Array.isArray(m.p)) seen(m.p);
      };
      ws.onerror = () => res(b);
      ws.onopen = () =>
        ws.send(JSON.stringify({ t: "hello", player: `p-load-${i}-xxxx`, name: `Bot${i}`, char: "gato_negro", best: 0, ...(legacy ? {} : { caps: ["bin"] }), ...(i % 2 ? { crew: KEY } : {}) }));
    });
  const bs = [];
  for (let i = 0; i < bots; i++) bs.push(await bot(i));
  const inside = bs.filter((b) => b.ok);
  const before = sample();
  measuring = true;
  const start = Date.now();
  let peak = before.rss;
  const timers = inside.map((b) => {
    let k = 0;
    return setInterval(() => {
      if (b.ws.readyState !== WebSocket.OPEN) return;
      // Riding round the park: ~100 units/s, turning a little, bouncing off its edges.
      b.a += (Math.random() - 0.5) * 0.4;
      b.x += Math.cos(b.a) * 8;
      b.y += Math.sin(b.a) * 8;
      if (b.x < 0 || b.x > W) b.a = Math.PI - b.a;
      if (b.y < 0 || b.y > H) b.a = -b.a;
      const q = [0, r3(Math.sin(b.a / 2)), 0, r3(Math.cos(b.a / 2))];
      const p = [r2(b.x), r2(Math.random() * 3), r2(b.y), ...q, r2(b.x + 1.5), r2(1.2), r2(b.y - 0.7), ...q,
        r2(Math.random()), r2(Math.random() - 0.5), (Date.now() % 100000), 32 | (Math.random() < 0.3 ? 1 : 0), 0, r2(Math.random() * 2), r2(80 + Math.random() * 40), -1, 0, 0, -1, -1, -1, 0];
      b.ws.send(JSON.stringify({ t: "s", p }));
      k += 1;
      if (k % 120 === b.i % 120) b.ws.send(JSON.stringify({ t: b.i % 2 ? "cchat" : "chat", text: `hola ${b.i}` }));
    }, 83);
  });
  while (Date.now() - start < seconds * 1000) {
    await wait(1000);
    peak = Math.max(peak, sample().rss);
  }
  const after = sample();
  const elapsed = (Date.now() - start) / 1000;
  measuring = false;
  timers.forEach(clearInterval);
  delays.sort((a, b) => a - b);
  const pct = (q) => delays[Math.min(delays.length - 1, Math.floor(delays.length * q))] ?? NaN;
  const result = {
    bots,
    inside: inside.length,
    refused,
    open: inside.filter((b) => b.ws.readyState === WebSocket.OPEN).length,
    p50: pct(0.5),
    p95: pct(0.95),
    p99: pct(0.99),
    cpu: ((after.cpu - before.cpu) / elapsed) * 100,
    rss: peak,
    /** What each player receives, bytes per second (with headers), and messages per second. */
    perPlayer: stats.bytes / inside.length / elapsed,
    msgs: stats.msgs / inside.length / elapsed,
  };
  inside.forEach((b) => b.ws.close());
  server.kill();
  return result;
}

export const describe = (r) =>
  [
    `${r.bots} bots: in ${r.inside}, refused ${r.refused}, still connected ${r.open}`,
    `state delay bot→bot: p50 ${r.p50} ms, p95 ${r.p95} ms, p99 ${r.p99} ms`,
    `server CPU ${r.cpu.toFixed(1)}% of one core, memory peak ${r.rss.toFixed(0)} MB`,
    `each player receives ${(r.perPlayer / 1024).toFixed(1)} KB/s (${r.msgs.toFixed(0)} messages/s): the server sends ${((r.perPlayer * r.inside * 3600) / 1e9).toFixed(2)} GB per hour`,
  ].join("\n");

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await loadTest({ bots: Number(process.argv[2] ?? 40), seconds: Number(process.argv[3] ?? 30), legacy: process.argv[4] === "legacy" });
  console.log(describe(r));
  process.exit(0);
}
