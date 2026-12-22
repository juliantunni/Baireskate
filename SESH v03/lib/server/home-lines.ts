import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { getDb, type Db } from "@/lib/db";
import { LINES_MAX, LINES_PER_SPOT, type HomeLine, type HomeLineInfo } from "@/lib/home-lines";

/**
 * The home's recorded lines (lib/home-lines.ts): in the database (shared by the previews and the real
 * site, so each one says if it's `live`), or in .data/home-lines.json on your own computer.
 */
export interface LineStore {
  /** The newest of a place, with their states (`liveOnly`: the real site's). */
  of(spot: string, liveOnly: boolean): Promise<HomeLine[]>;
  list(): Promise<HomeLineInfo[]>;
  /** Null when there's no room for more. */
  add(line: Omit<HomeLine, "id">): Promise<HomeLineInfo | null>;
  setLive(id: string, live: boolean): Promise<void>;
  remove(id: string): Promise<void>;
}

type Stored = HomeLine & { live: boolean };
const newId = () => `l_${randomBytes(6).toString("hex")}`;
const infoOf = (l: Stored): HomeLineInfo => ({ id: l.id, spot: l.spot, live: l.live, seconds: Math.round((l.t.at(-1) ?? 0) / 100) / 10 });
const lineOf = ({ id, spot, look, t, states }: Stored): HomeLine => ({ id, spot, look, t, states });

export function fileLines(file = path.join(process.cwd(), ".data", "home-lines.json")): LineStore {
  const read = async (): Promise<Stored[]> => {
    try {
      return JSON.parse(await readFile(file, "utf8")) as Stored[];
    } catch {
      return [];
    }
  };
  const write = async (lines: Stored[]) => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(lines));
  };
  return {
    of: async (spot, liveOnly) => (await read()).filter((l) => l.spot === spot && (l.live || !liveOnly)).slice(-LINES_PER_SPOT).map(lineOf),
    list: async () => (await read()).map(infoOf),
    add: async (line) => {
      const lines = await read();
      if (lines.length >= LINES_MAX) return null;
      const stored: Stored = { ...line, id: newId(), live: false };
      await write([...lines, stored]);
      return infoOf(stored);
    },
    setLive: async (id, live) => write((await read()).map((l) => (l.id === id ? { ...l, live } : l))),
    remove: async (id) => write((await read()).filter((l) => l.id !== id)),
  };
}

export function dbLines(db: Db): LineStore {
  let ready: Promise<unknown> | null = null;
  const table = () =>
    (ready ??= db
      .execute(sql`create table if not exists park_home_lines (id text primary key, spot text not null, live boolean not null default false, data jsonb not null, at timestamptz not null default now())`)
      .catch((error: unknown) => {
        ready = null;
        throw error;
      }));
  return {
    of: async (spot, liveOnly) => {
      await table();
      const { rows } = await db.execute(sql`select id, data from park_home_lines where spot = ${spot} and (live or not ${liveOnly}::boolean) order by at desc limit ${LINES_PER_SPOT}`);
      return rows.map((r) => ({ ...(r.data as Omit<HomeLine, "id">), id: String(r.id) }));
    },
    list: async () => {
      await table();
      const { rows } = await db.execute(sql`select id, spot, live, (data->'t'->>-1)::numeric as ms from park_home_lines order by at`);
      return rows.map((r) => ({ id: String(r.id), spot: String(r.spot), live: r.live === true, seconds: Math.round(Number(r.ms ?? 0) / 100) / 10 }));
    },
    add: async (line) => {
      await table();
      const id = newId();
      const { rows } = await db.execute(
        sql`insert into park_home_lines (id, spot, data) select ${id}, ${line.spot}, ${JSON.stringify(line)}::jsonb where (select count(*) from park_home_lines) < ${LINES_MAX} returning id`,
      );
      return rows.length ? infoOf({ ...line, id, live: false }) : null;
    },
    setLive: async (id, live) => {
      await table();
      await db.execute(sql`update park_home_lines set live = ${live} where id = ${id}`);
    },
    remove: async (id) => {
      await table();
      await db.execute(sql`delete from park_home_lines where id = ${id}`);
    },
  };
}

let store: LineStore | null = null;
export const homeLines = (): LineStore => {
  if (!store) {
    const db = getDb();
    store = db ? dbLines(db) : fileLines();
  }
  return store;
};
