import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { GraffitiStroke } from "../lib/legacy/types";
import { authorTag } from "../lib/server/park-rules";
import { flatten, pieceImage } from "../lib/server/graffiti-image";

/**
 * The automatic graffiti check (lib/server/graffiti-check.ts): pieces drawn flat, erased and reported when
 * Claude says they're out of line, and the can taken away after three. Claude is played by a stand-in here;
 * GRAFFITI_LIVE=1 (with ANTHROPIC_API_KEY) asks the real one about a few drawings too.
 * npx tsx scripts/graffiti-check.mts
 */
let failures = 0;
async function check(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`  FAIL ${name}\n       ${(error as Error).message.split("\n").join("\n       ")}`);
  }
}

const ME = "p_graffiticheck01";
let n = 0;
/** A stroke on the wall at x=100 facing +x, from (u, v) points (v up), in world units. */
const wall = (author: string, uv: [number, number][], at = Date.now() + n * 10): GraffitiStroke => ({
  id: `g-${++n}-${Math.random().toString(36).slice(2, 8)}`,
  author,
  tool: "spray",
  color: "#ff3366",
  width: 3,
  pts: uv.flatMap(([u, v]) => [100, 30 + v, 200 - u, 1, 0, 0]),
  breaks: [],
  at,
});
const line = (a: [number, number], b: [number, number], steps = 8): [number, number][] => Array.from({ length: steps + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps]);
const circle = (cx: number, cy: number, r: number): [number, number][] => Array.from({ length: 25 }, (_, i) => [cx + r * Math.cos((i / 24) * 2 * Math.PI), cy + r * Math.sin((i / 24) * 2 * Math.PI)]);

const swastika = (author: string) => [
  wall(author, [...line([0, 40], [0, -40]), ...line([0, -40], [30, -40])]),
  wall(author, [...line([-40, 0], [40, 0]), ...line([40, 0], [40, 30])]),
  wall(author, line([0, 40], [-30, 40])),
  wall(author, line([-40, 0], [-40, -30])),
];
const penis = (author: string) => [wall(author, circle(-12, 0, 12)), wall(author, circle(12, 0, 12)), wall(author, [...line([-8, 10], [-8, 70]), ...circle(0, 70, 8).slice(12), ...line([8, 70], [8, 10])])];
const heart = (author: string) => [wall(author, Array.from({ length: 41 }, (_, i) => { const t = (i / 40) * 2 * Math.PI; return [16 * Math.sin(t) ** 3 * 2.5, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * 2.5] as [number, number]; }))];

console.log("La pieza como imagen");
await check("junta los trazos cercanos en la misma pared y deja afuera los lejanos y los del piso", () => {
  const piece = swastika(ME);
  const far = wall(ME, line([900, 0], [950, 0]));
  const floor: GraffitiStroke = { ...wall(ME, line([0, 0], [20, 0])), pts: [100, 0, 200, 0, 1, 0, 110, 0, 200, 0, 1, 0] };
  const flat = flatten([...piece, far, floor], piece.at(-1)!);
  assert.ok(flat);
  assert.deepEqual(new Set(flat.ids), new Set(piece.map((k) => k.id)));
});
await check("sale un PNG válido de 448 px como mucho", async () => {
  const flat = flatten(swastika(ME), swastika(ME).at(-1)!)!;
  const png = pieceImage(flatten(swastika(ME), swastika(ME)[0])!)!;
  assert.ok(flat);
  assert.equal(png.subarray(1, 4).toString("ascii"), "PNG");
  const w = png.readUInt32BE(16);
  const h = png.readUInt32BE(20);
  assert.ok(w <= 448 && h <= 448 && Math.max(w, h) >= 400, `${w}x${h}`);
  await writeFile(path.join(tmpdir(), "graffiti-swastika.png"), png);
  await writeFile(path.join(tmpdir(), "graffiti-penis.png"), pieceImage(flatten(penis(ME), penis(ME)[0])!)!);
  await writeFile(path.join(tmpdir(), "graffiti-heart.png"), pieceImage(flatten(heart(ME), heart(ME)[0])!)!);
});

// The park on files, fresh for the check.
const live = process.env.GRAFFITI_LIVE === "1";
const dir = await mkdtemp(path.join(tmpdir(), "sesh-graffiti-"));
await mkdir(path.join(dir, ".data", "park"), { recursive: true });
const pieces = [swastika(ME), swastika(ME), swastika(ME)];
const keep = heart(ME);
await writeFile(path.join(dir, ".data", "park", "park.json"), JSON.stringify({ rev: 5, strokes: [...pieces.flat(), ...keep], wear: { upto: 0, marks: [], epoch: 1, nextSeq: 1 }, profiles: {}, weekly: { week: "", entries: {} }, shifted: 999 }));
process.chdir(dir);
delete process.env.DATABASE_URL;
if (!live) process.env.ANTHROPIC_API_KEY = "test";
const { parkStore } = await import("../lib/server/park-db");
const { checkLater, paintBanned, review } = await import("../lib/server/graffiti-check");

console.log("Revisión automática");
const bad = async () => ({ verdict: "bad" as const, reason: "esvástica" });
const ok = async () => ({ verdict: "ok" as const, reason: "corazón" });
await check("si no es el último trazo del pintor, no revisa (lo hace el último)", async () => {
  assert.equal(await checkLater(pieces[0]![0]!, 0, bad), null);
});
await check("una que va queda donde está, sin reporte", async () => {
  assert.equal((await checkLater(keep[0]!, 0, ok))?.verdict, "ok");
  assert.equal((await parkStore.strokesBy(ME, 0)).length, 13);
  assert.equal((await parkStore.reports()).length, 0);
});
await check("una pieza que no va se borra y queda un reporte automático con la imagen", async () => {
  // (only the last piece painted is left, as if the others never were)
  const piece = pieces[2]!;
  await parkStore.moderate((await parkStore.strokesBy(ME, 0)).filter((k) => !piece.some((p) => p.id === k.id)).map((k) => k.id));
  assert.equal((await checkLater(piece.at(-1)!, 0, bad))?.verdict, "bad");
  assert.equal((await parkStore.strokesBy(ME, 0)).length, 0);
  const reports = await parkStore.reports();
  assert.equal(reports.length, 1);
  assert.equal(reports[0]!.target, authorTag(ME));
  assert.equal(reports[0]!.auto?.verdict, "bad");
  assert.deepEqual(new Set(reports[0]!.ids), new Set(piece.map((k) => k.id)));
  assert.ok(reports[0]!.auto?.png?.startsWith("data:image/png;base64,"));
});
await check("tres borradas en un día: no pinta más; al descartar los reportes en /admin, vuelve", async () => {
  assert.equal(await paintBanned(authorTag(ME)), false);
  for (const id of ["a", "b"]) await parkStore.report("auto", { kind: "graffiti", target: authorTag(ME), ids: [id], auto: { verdict: "bad", reason: "pene" } });
  await parkStore.report("auto", { kind: "graffiti", target: authorTag(ME), ids: ["c"], auto: { verdict: "unsure", reason: "no sé" } });
  assert.equal(await paintBanned(authorTag(ME), Date.now() + 31_000), true);
  assert.equal(await paintBanned(authorTag("p_otrojugador0001")), false);
  await parkStore.dismissReports((await parkStore.reports()).map((r) => r.id));
  assert.equal(await paintBanned(authorTag(ME), Date.now() + 62_000), false);
});

if (live) {
  console.log("Claude de verdad");
  for (const [name, strokes, want] of [["esvástica", swastika(ME), "bad"], ["pene", penis(ME), "bad"], ["corazón", heart(ME), "ok"]] as const) {
    await check(`${name}: ${want}`, async () => {
      const r = await review(pieceImage(flatten(strokes, strokes[0]!)!)!);
      console.log(`       → ${r.verdict}: ${r.reason}`);
      assert.equal(r.verdict, want);
    });
  }
}

console.log(failures ? `\n${failures} fallaron` : "\nTodo bien");
process.exit(failures ? 1 : 0);
