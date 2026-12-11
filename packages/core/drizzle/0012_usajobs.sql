CREATE TABLE "usajobs_queries" (
	"key" text PRIMARY KEY NOT NULL,
	"last_asked_at" timestamp with time zone NOT NULL,
	"newest_only" boolean NOT NULL
);
--> statement-breakpoint
ALTER TABLE "job_listing_sources" ADD COLUMN "closes_at" timestamp with time zone;