import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { getDb, type Db } from "@/lib/db";
import { readPark } from "@/lib/skate/maps/park-file";

/**
 * The levels moderators try in /admin: parks exported by the SESH Parks add-on, kept as they come (the
 * .park.json and its .glb). In the database online, in .data/levels on your own computer.
 */
export interface LevelInfo {
  id: string;
  name: string;
  /** When it was last uploaded (ms). */
  at: number;
  /** Metres. */
  width: number;
  length: number;
  bytes: number;
}
export interface Level extends LevelInfo {
  park: string;
  /** The .glb as base64, if it has decoration. */
  glb: string | null;
}
export interface LevelStore {
  /** Newest first. */
  list(): Promise<LevelInfo[]>;
  get(id: string): Promise<Level | null>;
  /** One with the same id takes the old one's place. */
  put(level: Level): Promise<void>;
  drop(id: string): Promise<void>;
}

/** Both files together: a request to the server can't carry more than 4.5 MB. */
export const LEVEL_MAX_BYTES = 4_200_000;
const MAX_LEVELS = 60;
export const LEVEL_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** What's wrong with an upload, to show as it is. */
export class LevelError extends Error {}

/** A level from what was uploaded, checked as the game checks it. */
export function makeLevel(park: string, glb: Uint8Array | null, at = Date.now()): Level {
  const bytes = Buffer.byteLength(park) + (glb?.length ?? 0);
  if (bytes > LEVEL_MAX_BYTES) throw new LevelError(`Pesa ${(bytes / 1e6).toFixed(1)} MB: el máximo es ${(LEVEL_MAX_BYTES / 1e6).toFixed(1)}. Achicá las texturas del decorado.`);
  let read: ReturnType<typeof readPark>;
  try {
    read = readPark(park);
  } catch (error) {
    throw new LevelError((error as Error).message);
  }
  const { map, decor } = read;
  if (typeof map.id !== "string" || !LEVEL_ID.test(map.id) || typeof map.name !== "string") throw new LevelError("El park no tiene un nombre que sirva: cambiáselo en Blender y exportalo de nuevo.");
  if (decor && !glb) throw new LevelError(`Este park tiene decorado: subí también ${decor.file}.`);
  if (glb && Buffer.from(glb.subarray(0, 4)).toString("latin1") !== "glTF") throw new LevelError("El .glb está dañado: exportalo de nuevo desde Blender.");
  return { id: map.id, name: map.name.slice(0, 80) || map.id, at, width: map.width / 15, length: map.height / 15, bytes, park, glb: decor && glb ? Buffer.from(glb).toString("base64") : null };
}

const infoOf = ({ id, name, at, width, length, bytes }: LevelInfo): LevelInfo => ({ id, name, at, width, length, bytes });

export function fileLevels(dir = path.join(process.cwd(), ".data", "levels")): LevelStore {
  const file = (id: string) => path.join(dir, `${id}.json`);
  const get = async (id: string): Promise<Level | null> => {
    if (!LEVEL_ID.test(id)) return null;
    try {
      return JSON.parse(await readFile(file(id), "utf8")) as Level;
    } catch {
      return null;
    }
  };
  const list = async () => {
    const names = await readdir(dir).catch(() => [] as string[]);
    const all = await Promise.all(names.filter((n) => n.endsWith(".json")).map((n) => get(n.slice(0, -5))));
    return all.filter((l): l is Level => l !== null).map(infoOf).sort((a, b) => b.at - a.at);
  };
  return {
    list,
    get,
    async put(level) {
      const now = await list();
      if (now.length >= MAX_LEVELS && !now.some((l) => l.id === level.id)) throw new LevelError("Hay demasiados niveles: borrá alguno.");
      await mkdir(dir, { recursive: true });
      await writeFile(file(level.id), JSON.stringify(level));
    },
    async drop(id) {
      if (LEVEL_ID.test(id)) await rm(file(id), { force: true });
    },
  };
}

function dbLevels(db: Db): LevelStore {
  let ready: Promise<unknown> | null = null;
  const table = () =>
    (ready ??= db
      .execute(sql`create table if not exists park_levels (id text primary key, name text not null, at bigint not null, width real not null, length real not null, bytes integer not null, park text not null, glb text)`)
      .catch((error: unknown) => {
        ready = null;
        throw error;
      }));
  const info = (r: Record<string, unknown>): LevelInfo => ({ id: String(r.id), name: String(r.name), at: Number(r.at), width: Number(r.width), length: Number(r.length), bytes: Number(r.bytes) });
  return {
    async list() {
      await table();
      const { rows } = await db.execute(sql`select id, name, at, width, length, bytes from park_levels order by at desc`);
      return rows.map(info);
    },
    async get(id) {
      await table();
      const { rows } = await db.execute(sql`select * from park_levels where id = ${id}`);
      const r = rows[0];
      return r ? { ...info(r), park: String(r.park), glb: (r.glb as string | null) ?? null } : null;
    },
    async put(l) {
      await table();
      const { rows } = await db.execute(sql`select count(*)::int as n from park_levels where id <> ${l.id}`);
      if (Number(rows[0]?.n ?? 0) >= MAX_LEVELS) throw new LevelError("Hay demasiados niveles: borrá alguno.");
      await db.execute(sql`
        insert into park_levels (id, name, at, width, length, bytes, park, glb) values (${l.id}, ${l.name}, ${l.at}, ${l.width}, ${l.length}, ${l.bytes}, ${l.park}, ${l.glb})
        on conflict (id) do update set name = excluded.name, at = excluded.at, width = excluded.width, length = excluded.length, bytes = excluded.bytes, park = excluded.park, glb = excluded.glb`);
    },
    async drop(id) {
      await table();
      await db.execute(sql`delete from park_levels where id = ${id}`);
    },
  };
}

const holder = globalThis as unknown as { __seshLevels?: LevelStore };
export const levels = (): LevelStore => {
  const db = getDb();
  return (holder.__seshLevels ??= db ? dbLevels(db) : fileLevels());
};
