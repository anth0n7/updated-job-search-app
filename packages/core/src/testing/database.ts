import { randomBytes } from "node:crypto";
import pg from "pg";
import { connectDatabase, type Database } from "../db/client.ts";
import { runMigrations } from "../db/migrate.ts";

export interface TestDatabase {
  db: Database;
  url: string;
  destroy: () => Promise<void>;
}

// A server-level URL the tests may create and drop databases on.
// CI sets it to the Postgres service; locally it defaults to the local server.
function adminUrl(): string {
  return process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/postgres";
}

// Creates a fresh, migrated database that only this caller uses.
export async function createTestDatabase(prefix = "ardua_test"): Promise<TestDatabase> {
  const name = `${prefix}_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: adminUrl() });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();

  const url = new URL(adminUrl());
  url.pathname = `/${name}`;
  const { db, close } = connectDatabase(url.toString());
  await runMigrations(db);

  return {
    db,
    url: url.toString(),
    destroy: async () => {
      await close();
      const cleanup = new pg.Client({ connectionString: adminUrl() });
      await cleanup.connect();
      await cleanup.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await cleanup.end();
    },
  };
}
