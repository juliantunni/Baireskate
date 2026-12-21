/**
 * Load test for the live server: `node load-test.mjs [bots] [seconds]` (default 40 bots, 60 s).
 * Starts its own server (MAX_PLAYERS from the environment, or bots+5), then each bot rides like the
 * game does: its state ~12 times a second, a chat line now and then, half of them in a crew (crew chat).
 * Reports who got in, the delay from one bot's state to another's screen, the server's CPU and memory,
 * and the traffic each player receives. Not part of CI (it takes a minute).
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const BOTS = Number(process.argv[2] ?? 40);
const SECONDS = Number(process.argv[3] ?? 60);
const PORT = 2650;
const MAX = process.env.MAX_PLAYERS ?? String(BOTS + 5);
const server = spawn(process.execPath, ["server.mjs"], {
  cwd: fileURLToPath(new URL(".", import.meta.url)),
  env: { ...process.env, PORT: String(PORT), KEEP_AWAKE: "0", MAX_PLAYERS: MAX },
  stdio: "ignore",
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(800);

/** The server's CPU time (s) and memory (MB), from /proc. */
const TICK = 100;
function sample() {
  const stat = readFileSync(`/proc/${server.pid}/stat`, "utf8").split(") ")[1].split(" ");
  const cpu = (Number(stat[11]) + Number(stat[12])) / TICK;
  const rss = Number(readFileSync(`/proc/${server.pid}/statm`, "utf8").split(" ")[1]) * 4096 / 1e6;
  return { cpu, rss };
}

const KEY = "load-crew-key-aaaaaaaaaaaa";
const bots = [];
let refused = 0;
const delays = [];
let bytesIn = 0;
let msgsIn = 0;
function bot(i) {
  return new Promise((res) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
    const b = { ws, id: "", i, ok: false };
    ws.onmessage = (e) => {
      const data = String(e.data);
      bytesIn += data.length;
      msgsIn += 1;
      const m = JSON.parse(data);
      if (m.t === "welcome") {
        b.id = m.id;
        b.ok = true;
        res(b);
      } else if (m.t === "full") {
        refused += 1;
        res(b);
      } else if (m.t === "s" && i === 0 && Array.isArray(m.p)) {
        // (bot 0 measures: the sender's clock rides in the state's last number)
        delays.push(Date.now() - m.p[17]);
      }
    };
    ws.onerror = () => res(b);
    ws.onopen = () => ws.send(JSON.stringify({ t: "hello", player: `p-load-${i}-xxxx`, name: `Bot${i}`, char: "gato_negro", best: 0, ...(i % 2 ? { crew: KEY } : {}) }));
  });
}

const t0 = Date.now();
for (let i = 0; i < BOTS; i++) bots.push(await bot(i));
const joinMs = Date.now() - t0;
const inside = bots.filter((b) => b.ok);
const before = sample();
const start = Date.now();
const timers = inside.map((b) => {
  let k = 0;
  return setInterval(() => {
    if (b.ws.readyState !== WebSocket.OPEN) return;
    const p = Array.from({ length: 18 }, () => Math.round(Math.random() * 1000) / 10);
    p[17] = Date.now();
    b.ws.send(JSON.stringify({ t: "s", p }));
    k += 1;
    // a line every ~10 s (park chat; crew chat for crew members)
    if (k % 120 === b.i % 120) b.ws.send(JSON.stringify({ t: b.i % 2 ? "cchat" : "chat", text: `hola ${b.i}` }));
  }, 83);
});
let peak = before.rss;
while (Date.now() - start < SECONDS * 1000) {
  await wait(1000);
  peak = Math.max(peak, sample().rss);
}
const after = sample();
timers.forEach(clearInterval);
const elapsed = (Date.now() - start) / 1000;
delays.sort((a, b) => a - b);
const pct = (q) => delays[Math.min(delays.length - 1, Math.floor(delays.length * q))] ?? NaN;
const stillOpen = inside.filter((b) => b.ws.readyState === WebSocket.OPEN).length;
console.log(`bots ${BOTS}, MAX_PLAYERS ${MAX}: in ${inside.length}, refused (full) ${refused}, still connected after ${SECONDS}s ${stillOpen} (joined in ${joinMs} ms)`);
console.log(`state delay bot→bot: p50 ${pct(0.5)} ms, p95 ${pct(0.95)} ms, p99 ${pct(0.99)} ms, max ${delays.at(-1)} ms (${delays.length} samples)`);
console.log(`server CPU ${(((after.cpu - before.cpu) / elapsed) * 100).toFixed(1)}% of one core, memory ${after.rss.toFixed(0)} MB (peak ${peak.toFixed(0)} MB)`);
console.log(`each player receives ~${((bytesIn / inside.length / elapsed) / 1024).toFixed(0)} KB/s, ${(msgsIn / inside.length / elapsed).toFixed(0)} messages/s`);
inside.forEach((b) => b.ws.close());
server.kill();
process.exit(0);
