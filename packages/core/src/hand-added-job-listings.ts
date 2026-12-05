import type { HandAddedJobListingInput } from "@ardua/shared";
import { and, count, eq } from "drizzle-orm";
import type { Database } from "./db/client.ts";
import { jobListings } from "./db/schema.ts";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

// Writes hand-added Job Listings: the only Job Listings an account's own request may
// write, since only their owner can see them. Reads go through viewerJobListings.

export async function insertHandAddedJobListing(
  tx: Tx,
  ownerUserId: string,
  listing: HandAddedJobListingInput,
  now: Date,
): Promise<string> {
  const [row] = await tx
    .insert(jobListings)
    .values({ ...listing, kind: "hand_added", ownerUserId, postedAt: now, createdAt: now })
    .returning({ id: jobListings.id });
  return row!.id;
}

// Deletes the Job Listing if it's one this owner added by hand; returns whether it did.
export async function deleteIfHandAdded(tx: Tx, ownerUserId: string, jobListingId: string): Promise<boolean> {
  const deleted = await tx
    .delete(jobListings)
    .where(
      and(
        eq(jobListings.id, jobListingId),
        eq(jobListings.kind, "hand_added"),
        eq(jobListings.ownerUserId, ownerUserId),
      ),
    )
    .returning({ id: jobListings.id });
  return deleted.length > 0;
}

export async function countHandAdded(tx: Tx, ownerUserId: string): Promise<number> {
  const [row] = await tx
    .select({ n: count() })
    .from(jobListings)
    .where(eq(jobListings.ownerUserId, ownerUserId));
  return row!.n;
}
