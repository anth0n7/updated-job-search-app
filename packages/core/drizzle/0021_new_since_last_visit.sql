ALTER TABLE "users" ADD COLUMN "feed_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "feed_new_since" timestamp with time zone;