import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { coinsFor, priceOf } from "@/lib/legacy/unlocks";
import {
  BOARD_PRICE,
  DEFAULT_BOARD,
  MAX_BOARD_ART,
  MAX_BOARDS,
  MAX_STROKE_POINTS,
  MAX_STROKES,
  type GraffitiStroke,
  type ParkOp,
  type ParkSnapshot,
  type PlayerProfile,
  type WearMark,
} from "@/lib/legacy/types";

/**
 * The park's memory on the server: graffiti, floor wear and player profiles.
 *
 * Today it lives in files next to the game (.data/park/), so the computer and
 * the phone share one park. Everything goes through `ParkStore`, so moving it
 * to a real database for online play only means writing another one of these.
 */
export interface ParkStore {
  snapshot(): Promise<ParkSnapshot>;
  apply(op: ParkOp): Promise<{ rev: number; profile?: PlayerProfile; seqs?: number[]; coins?: number }>;
}

interface Saved {
  rev: number;
  strokes: GraffitiStroke[];
  wear: { upto: number; marks: WearMark[]; epoch: number; nextSeq: number };
  profiles: Record<string, PlayerProfile>;
}

const EMPTY: Saved = { rev: 1, strokes: [], wear: { upto: 0, marks: [], epoch: 1, nextSeq: 1 }, profiles: {} };

const HEX = /^#[0-9a-f]{6}$/i;

/** Shop items no longer sold, with what they cost: whoever bought one gets the coins back. */
const RETIRED: Record<string, number> = { "brush:roller": 300 };
const ID = /^[\w-]{4,64}$/;

const finite = (values: unknown, max: number): number[] | null => {
  if (!Array.isArray(values) || values.length > max) return null;
  for (const v of values) if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return values as number[];
};

class FileParkStore implements ParkStore {
  private readonly dir = path.join(process.cwd(), ".data", "park");
  private state: Saved | null = null;
  private base: string | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  private async load(): Promise<Saved> {
    if (this.state) return this.state;
    await mkdir(this.dir, { recursive: true });
    try {
      this.state = { ...EMPTY, ...(JSON.parse(await readFile(path.join(this.dir, "park.json"), "utf8")) as Saved) };
    } catch {
      this.state = structuredClone(EMPTY);
    }
    try {
      this.base = await readFile(path.join(this.dir, "wear.png.txt"), "utf8");
    } catch {
      this.base = null;
    }
    if (this.base === "") this.base = null;
    return this.state;
  }

  /** Writes a file whole or not at all (a temp file renamed over the old one). */
  private async writeAtomic(name: string, data: string): Promise<void> {
    const file = path.join(this.dir, name);
    await writeFile(`${file}.tmp`, data, "utf8");
    await rename(`${file}.tmp`, file);
  }

  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      const state = this.state;
      if (state) void this.serial(() => this.writeAtomic("park.json", JSON.stringify(state)));
    }, 400);
  }

  /** One change at a time. */
  private serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  async snapshot(): Promise<ParkSnapshot> {
    const s = await this.load();
    return { rev: s.rev, strokes: s.strokes, wear: { base: this.base, upto: s.wear.upto, marks: s.wear.marks, epoch: s.wear.epoch } };
  }

  apply(op: ParkOp): Promise<{ rev: number; profile?: PlayerProfile; seqs?: number[]; coins?: number }> {
    return this.serial(async () => {
      const s = await this.load();
      const bump = () => {
        s.rev += 1;
        this.scheduleSave();
      };
      switch (op.op) {
        case "stroke": {
          const k = op.stroke;
          const pts = finite(k?.pts, MAX_STROKE_POINTS * 6);
          const breaks = finite(k?.breaks ?? [], MAX_STROKE_POINTS);
          const reach = k?.reach === undefined ? undefined : finite(k.reach, MAX_STROKE_POINTS * 2);
          const caps = k?.caps === undefined ? undefined : finite(k.caps, 2);
          if (reach === null || caps === null || (reach && pts && reach.length !== (pts.length / 6) * 2) || (caps && caps.length !== 2)) throw new Error("trazo inválido");
          if (!k || !ID.test(k.id) || !HEX.test(k.color) || !pts || pts.length % 6 !== 0 || pts.length < 12 || !breaks) throw new Error("trazo inválido");
          if (k.tool !== "marker" && k.tool !== "spray") throw new Error("herramienta inválida");
          if (s.strokes.some((o) => o.id === k.id)) return { rev: s.rev };
          s.strokes.push({
            id: k.id,
            author: String(k.author ?? "").slice(0, 64),
            tool: k.tool,
            color: k.color.toLowerCase(),
            width: Math.min(30, Math.max(0.2, Number(k.width) || 1)),
            pts,
            breaks,
            ...(reach ? { reach } : {}),
            ...(caps ? { caps: [caps[0] ?? 0, caps[1] ?? 0] as [number, number] } : {}),
            at: Date.now(),
          });
          // The oldest pieces go first if the park ever fills up.
          if (s.strokes.length > MAX_STROKES) s.strokes.splice(0, s.strokes.length - MAX_STROKES);
          bump();
          return { rev: s.rev };
        }
        case "erase": {
          const ids = new Set(Array.isArray(op.ids) ? op.ids.map(String) : []);
          const before = s.strokes.length;
          s.strokes = s.strokes.filter((k) => !ids.has(k.id));
          if (s.strokes.length !== before) bump();
          return { rev: s.rev };
        }
        case "clearGraffiti":
          s.strokes = [];
          bump();
          return { rev: s.rev };
        case "marks": {
          if (!Array.isArray(op.marks) || op.marks.length > 500) throw new Error("marcas inválidas");
          const seqs: number[] = [];
          for (const m of op.marks) {
            const pts = finite(m?.pts, 4000);
            if (!pts || pts.length < 2 || pts.length % 2 !== 0) continue;
            if (!["dirt", "skid", "scuff", "clean"].includes(m.kind)) continue;
            const seq = s.wear.nextSeq++;
            s.wear.marks.push({ seq, kind: m.kind, w: Math.min(40, Math.max(0.2, Number(m.w) || 1)), a: Math.min(1, Math.max(0.005, Number(m.a) || 0.1)), pts });
            seqs.push(seq);
          }
          if (seqs.length) bump();
          return { rev: s.rev, seqs };
        }
        case "wearBase": {
          // A client folded the marks up to `upto` into a new picture of the floor.
          if (typeof op.png !== "string" || !op.png.startsWith("data:image/png;base64,") || op.png.length > 12_000_000) throw new Error("imagen inválida");
          if (op.epoch !== s.wear.epoch || op.upto <= s.wear.upto) return { rev: s.rev };
          this.base = op.png;
          s.wear.upto = op.upto;
          s.wear.marks = s.wear.marks.filter((m) => m.seq > op.upto);
          await this.writeAtomic("wear.png.txt", op.png);
          bump();
          return { rev: s.rev };
        }
        case "clearWear":
          this.base = null;
          s.wear = { upto: s.wear.nextSeq - 1, marks: [], epoch: s.wear.epoch + 1, nextSeq: s.wear.nextSeq };
          await this.writeAtomic("wear.png.txt", "");
          bump();
          return { rev: s.rev };
        case "combo":
        case "buy":
        case "boardSave":
        case "boardSelect":
        case "boardBuy":
        case "profile": {
          if (!ID.test(op.player)) throw new Error("jugador inválido");
          const saved = s.profiles[op.player] as Partial<PlayerProfile> | undefined;
          const boards = saved?.boards?.length ? saved.boards : [{ ...DEFAULT_BOARD }];
          const profile: PlayerProfile = {
            id: op.player,
            coins: saved?.coins ?? 0,
            owned: saved?.owned ?? [],
            bestCombo: saved?.bestCombo ?? 0,
            boards,
            activeBoard: boards.some((b) => b.id === saved?.activeBoard) ? saved!.activeBoard! : boards[0]!.id,
          };
          s.profiles[op.player] = profile;
          // Items taken out of the shop are refunded.
          for (const [item, price] of Object.entries(RETIRED)) {
            if (!profile.owned.includes(item)) continue;
            profile.owned = profile.owned.filter((o) => o !== item);
            profile.coins += price;
            this.scheduleSave();
          }
          if (op.op === "combo") {
            // The server works out the coins (a combo can't be worth more than this, to keep typos out).
            const points = Math.min(2_000_000, Math.max(0, Math.round(Number(op.points) || 0)));
            const coins = coinsFor(points);
            profile.coins += coins;
            profile.bestCombo = Math.max(profile.bestCombo, points);
            this.scheduleSave();
            // (without the boards: their drawings are heavy and haven't changed)
            return { rev: s.rev, profile: { ...profile, boards: [] }, coins };
          }
          if (op.op === "boardBuy") {
            if (profile.boards.length >= MAX_BOARDS) throw new Error("la colección está llena");
            if (profile.coins < BOARD_PRICE) throw new Error("no alcanzan las monedas");
            profile.coins -= BOARD_PRICE;
            let n = profile.boards.length + 1;
            while (profile.boards.some((b) => b.id === `b-${n}`)) n += 1;
            profile.boards.push({ ...DEFAULT_BOARD, id: `b-${n}`, name: `Tabla ${n}` });
            profile.activeBoard = `b-${n}`;
            this.scheduleSave();
            return { rev: s.rev, profile };
          }
          if (op.op === "boardSelect") {
            if (!profile.boards.some((b) => b.id === op.id)) throw new Error("no tenés esa tabla");
            profile.activeBoard = op.id;
            this.scheduleSave();
            return { rev: s.rev, profile };
          }
          if (op.op === "boardSave") {
            const b = op.board;
            const i = profile.boards.findIndex((o) => o.id === b?.id);
            if (i < 0) throw new Error("no tenés esa tabla");
            const art = (v: unknown) => (typeof v === "string" && v.startsWith("data:image/png;base64,") && v.length <= MAX_BOARD_ART ? v : null);
            if (!HEX.test(b.deck) || !HEX.test(b.grip) || !HEX.test(b.wheels)) throw new Error("color inválido");
            profile.boards[i] = {
              id: b.id,
              name: String(b.name ?? "").slice(0, 24) || profile.boards[i]!.name,
              deck: b.deck.toLowerCase(),
              grip: b.grip.toLowerCase(),
              wheels: b.wheels.toLowerCase(),
              top: art(b.top),
              bottom: art(b.bottom),
            };
            this.scheduleSave();
            return { rev: s.rev, profile };
          }
          if (op.op === "buy") {
            const price = priceOf(String(op.item));
            if (price === null) throw new Error("no existe");
            if (price > 0 && !profile.owned.includes(op.item)) {
              if (profile.coins < price) throw new Error("no alcanzan las monedas");
              profile.coins -= price;
              profile.owned.push(op.item);
              this.scheduleSave();
            }
          }
          return { rev: s.rev, profile };
        }
        default:
          throw new Error("operación desconocida");
      }
    });
  }
}

// One store per server process, kept across hot reloads in development (bump the version when
// the store's code changes, so a reload swaps in the new one).
const STORE_VERSION = 5;
const holder = globalThis as unknown as { __seshParkStore?: { version: number; store: ParkStore } };
if (holder.__seshParkStore?.version !== STORE_VERSION) holder.__seshParkStore = { version: STORE_VERSION, store: new FileParkStore() };
export const parkStore: ParkStore = holder.__seshParkStore.store;
