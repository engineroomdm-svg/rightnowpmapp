import "server-only";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const globalForDb = globalThis as unknown as { __db?: Db };

/** Connects on first use, so `next build` never needs a database. */
export function getDb(): Db {
  if (!globalForDb.__db) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set. See .env.example.");
    const client = postgres(url, {
      // Neon and Supabase transaction poolers don't support prepared statements.
      prepare: false,
      max: 5,
      idle_timeout: 20,
    });
    globalForDb.__db = drizzle(client, { schema });
  }
  return globalForDb.__db;
}
