// Reset demo clears tables from a hand-written list, so a new per-account table could be
// missed and survive a reset. This fails until every table pointing at users is either
// cleared by Reset demo or kept on purpose below.
import { is } from "drizzle-orm";
import { PgTable, getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { DEMO_RESET_COLUMNS } from "./demo-accounts.ts";
import * as schema from "./db/schema.ts";

// Tables that point at users but keep their rows on Reset demo, with why.
const KEPT_ON_RESET = [
  "sessions.user_id", // the visitor stays signed in
  "accounts.user_id", // sign-in records, not demo data
  "ai_usage.user_id", // used live Matches don't refill
  "match_batches.user_id", // Demo Accounts' Matches are never scored ahead of time
  "match_batch_items.user_id",
  "watched_companies.added_by_user_id", // shared by every account; Demo Accounts can't add one
];

function columnsPointingAtUsers(): string[] {
  const found: string[] = [];
  for (const value of Object.values(schema)) {
    if (!is(value, PgTable)) continue;
    const config = getTableConfig(value);
    for (const fk of config.foreignKeys) {
      const ref = fk.reference();
      if (ref.foreignTable !== schema.users) continue;
      for (const column of fk.reference().columns) found.push(`${config.name}.${column.name}`);
    }
  }
  return found.sort();
}

describe("Reset demo", () => {
  it("clears or deliberately keeps every table that points at users", () => {
    const cleared = DEMO_RESET_COLUMNS.map((c) => `${getTableConfig(c.table).name}.${c.name}`);
    expect(columnsPointingAtUsers()).toEqual([...cleared, ...KEPT_ON_RESET].sort());
  });
});
