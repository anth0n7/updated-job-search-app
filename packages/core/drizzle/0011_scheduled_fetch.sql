CREATE TABLE "fetch_run_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fetch_run_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"board" text NOT NULL,
	"outcome" text NOT NULL,
	"found" integer DEFAULT 0 NOT NULL,
	"new" integer DEFAULT 0 NOT NULL,
	"changed" integer DEFAULT 0 NOT NULL,
	"closed" integer DEFAULT 0 NOT NULL,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "fetch_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"failure" text,
	"run_url" text
);
--> statement-breakpoint
CREATE TABLE "job_listing_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_listing_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"board" text NOT NULL,
	"external_id" text NOT NULL,
	"url" text NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"misses" integer DEFAULT 0 NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "job_listing_sources_external_id_unique" UNIQUE("provider","board","external_id")
);
--> statement-breakpoint
CREATE TABLE "watched_companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"board" text NOT NULL,
	"company_name" text NOT NULL,
	"company_domain" text,
	"status" text DEFAULT 'active' NOT NULL,
	"added_by_user_id" text,
	"last_fetched_at" timestamp with time zone,
	"etag" text,
	"empty_since" timestamp with time zone,
	"not_found_since" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "watched_companies_provider_board_unique" UNIQUE("provider","board")
);
--> statement-breakpoint
ALTER TABLE "job_listings" ADD COLUMN "places" jsonb;--> statement-breakpoint
ALTER TABLE "job_listings" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "job_listings" ADD COLUMN "wording_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "fetch_run_sources" ADD CONSTRAINT "fetch_run_sources_fetch_run_id_fetch_runs_id_fk" FOREIGN KEY ("fetch_run_id") REFERENCES "public"."fetch_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_listing_sources" ADD CONSTRAINT "job_listing_sources_job_listing_id_job_listings_id_fk" FOREIGN KEY ("job_listing_id") REFERENCES "public"."job_listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watched_companies" ADD CONSTRAINT "watched_companies_added_by_user_id_users_id_fk" FOREIGN KEY ("added_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fetch_run_sources_fetch_run_id_idx" ON "fetch_run_sources" USING btree ("fetch_run_id");--> statement-breakpoint
CREATE INDEX "job_listing_sources_job_listing_id_idx" ON "job_listing_sources" USING btree ("job_listing_id");