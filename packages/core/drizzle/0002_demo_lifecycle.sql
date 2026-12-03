CREATE TYPE "public"."ai_purpose" AS ENUM('match', 'demo_live_match', 'resume_parse');--> statement-breakpoint
CREATE TYPE "public"."ai_usage_status" AS ENUM('reserved', 'settled', 'released');--> statement-breakpoint
CREATE TABLE "ai_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"user_id" text,
	"account_kind" "account_kind" NOT NULL,
	"purpose" "ai_purpose" NOT NULL,
	"job_listing_id" uuid,
	"model" text NOT NULL,
	"input_tokens" integer,
	"cached_input_tokens" integer,
	"output_tokens" integer,
	"is_batch" boolean DEFAULT false NOT NULL,
	"reserved_cost_micro_usd" integer NOT NULL,
	"actual_cost_micro_usd" integer,
	"status" "ai_usage_status" NOT NULL,
	"anthropic_id" text
);
--> statement-breakpoint
CREATE TABLE "demo_ip_counts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ip_hash" text NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_job_listing_id_job_listings_id_fk" FOREIGN KEY ("job_listing_id") REFERENCES "public"."job_listings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_user_id_idx" ON "ai_usage" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "ai_usage_at_idx" ON "ai_usage" USING btree ("at");--> statement-breakpoint
CREATE INDEX "demo_ip_counts_ip_hash_at_idx" ON "demo_ip_counts" USING btree ("ip_hash","at");