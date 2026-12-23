import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { getDb, type Db } from "@/lib/db";
import { GHOSTS_EACH, type Ghost } from "@/lib/ghost";

/** The ghosts (lib/ghost.ts): in the database, or in .data/ghosts.json on your own computer. */
export interface GhostStore {
  get(id: string): Promise<Ghost | null>;
  /** Only what its link's card says. */
  card(id: string): Promise<GhostCard | null>;
  add(player: string, ghost: Omit<Ghost, "id">): Promise<string>;
  /** "Borrar mi cuenta": all of theirs. */
  removeOf(player: string): Promise<void>;
}

export type GhostCard = Pick<Ghost, "name" | "points">;

const newId = () => `g_${randomBytes(6).toString("hex")}`;

export function fileGhosts(file = path.join(process.cwd(), ".data", "ghosts.json")): GhostStore {
  type Stored = Ghost & { player: string };
  const read = async (): Promise<Stored[]> => {
    try {
      return JSON.parse(await readFile(file, "utf8")) as Stored[];
    } catch {
      return [];
    }
  };
  const write = async (list: Stored[]) => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(list));
  };
  return {
    get: async (id) => {
      const found = (await read()).find((g) => g.id === id);
      if (!found) return null;
      const { player: _player, ...ghost } = found;
      return ghost;
    },
    card: async (id) => {
      const found = (await read()).find((g) => g.id === id);
      return found ? { name: found.name, points: found.points } : null;
    },
    add: async (player, ghost) => {
      const list = await read();
      const id = newId();
      const old = list.filter((g) => g.player === player).slice(0, -(GHOSTS_EACH - 1));
      await write([...list.filter((g) => !old.includes(g)), { ...ghost, id, player }]);
      return id;
    },
    removeOf: async (player) => write((await read()).filter((g) => g.player !== player)),
  };
}

export function dbGhosts(db: Db): GhostStore {
  let ready: Promise<unknown> | null = null;
  const table = () =>
    (ready ??= (async () => {
      await db.execute(sql`create table if not exists park_ghosts (id text primary key, player text not null, data jsonb not null, at timestamptz not null default now())`);
      await db.execute(sql`create index if not exists park_ghosts_player_idx on park_ghosts (player, at)`);
    })().catch((error: unknown) => {
      ready = null;
      throw error;
    }));
  return {
    get: async (id) => {
      await table();
      const { rows } = await db.execute(sql`select data from park_ghosts where id = ${id}`);
      return rows[0] ? { ...(rows[0].data as Omit<Ghost, "id">), id } : null;
    },
    card: async (id) => {
      await table();
      const { rows } = await db.execute(sql`select data->>'name' as name, (data->>'points')::float8 as points from park_ghosts where id = ${id}`);
      return rows[0] ? { name: String(rows[0].name), points: Number(rows[0].points) } : null;
    },
    add: async (player, ghost) => {
      await table();
      const id = newId();
      await db.execute(sql`insert into park_ghosts (id, player, data) values (${id}, ${player}, ${JSON.stringify(ghost)}::jsonb)`);
      await db.execute(sql`delete from park_ghosts where player = ${player} and id not in (select id from park_ghosts where player = ${player} order by at desc limit ${GHOSTS_EACH})`);
      return id;
    },
    removeOf: async (player) => {
      await table();
      await db.execute(sql`delete from park_ghosts where player = ${player}`);
    },
  };
}

let store: GhostStore | null = null;
export const ghosts = (): GhostStore => {
  if (!store) {
    const db = getDb();
    store = db ? dbGhosts(db) : fileGhosts();
  }
  return store;
};
