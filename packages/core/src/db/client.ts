import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.ts";

export type Database = ReturnType<typeof drizzle<typeof schema>>;

// A transaction on it.
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export interface DatabaseConnection {
  db: Database;
  pool: pg.Pool;
  close: () => Promise<void>;
}

// pg already treats sslmode=require (Neon's URLs) as verify-full, and warns on every connection
// that this will change. Naming verify-full keeps today's behaviour and silences the warning.
function withExplicitSslMode(connectionString: string): string {
  const url = new URL(connectionString);
  const mode = url.searchParams.get("sslmode");
  if (mode === "prefer" || mode === "require" || mode === "verify-ca") {
    url.searchParams.set("sslmode", "verify-full");
  }
  return url.toString();
}

export function connectDatabase(connectionString: string): DatabaseConnection {
  const pool = new pg.Pool({ connectionString: withExplicitSslMode(connectionString), max: 5 });
  return { db: drizzle(pool, { schema }), pool, close: () => pool.end() };
}
