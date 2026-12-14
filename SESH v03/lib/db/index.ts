import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;

const holder = globalThis as unknown as { __seshDb?: Db };

/** The shared Neon database, or null when there's no DATABASE_URL (then the park lives in local files). */
export function getDb(): Db | null {
  if (!process.env.DATABASE_URL) return null;
  if (!holder.__seshDb) {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5, connectionTimeoutMillis: 5000, query_timeout: 10000 });
    holder.__seshDb = drizzle(pool, { schema });
  }
  return holder.__seshDb;
}
