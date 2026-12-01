import { desc } from "drizzle-orm";
import type { Database } from "./db/client.ts";
import { jobListings } from "./db/schema.ts";

export async function listJobListings(db: Database) {
  return db
    .select({
      id: jobListings.id,
      title: jobListings.title,
      companyName: jobListings.companyName,
      createdAt: jobListings.createdAt,
    })
    .from(jobListings)
    .orderBy(desc(jobListings.createdAt))
    .limit(50);
}
