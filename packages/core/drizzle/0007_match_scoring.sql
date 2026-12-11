CREATE TYPE "public"."demo_ip_use" AS ENUM('demo_creation', 'live_match');--> statement-breakpoint
ALTER TYPE "public"."ai_purpose" ADD VALUE 'match_retry';--> statement-breakpoint
CREATE TABLE "pasted_descriptions" (
	"user_id" text NOT NULL,
	"job_listing_id" uuid NOT NULL,
	"description" text NOT NULL,
	"pasted_at" timestamp with time zone NOT NULL,
	CONSTRAINT "pasted_descriptions_user_id_job_listing_id_pk" PRIMARY KEY("user_id","job_listing_id")
);
--> statement-breakpoint
ALTER TABLE "demo_ip_counts" ADD COLUMN "use" "demo_ip_use" DEFAULT 'demo_creation' NOT NULL;--> statement-breakpoint
ALTER TABLE "pasted_descriptions" ADD CONSTRAINT "pasted_descriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pasted_descriptions" ADD CONSTRAINT "pasted_descriptions_job_listing_id_job_listings_id_fk" FOREIGN KEY ("job_listing_id") REFERENCES "public"."job_listings"("id") ON DELETE cascade ON UPDATE no action;