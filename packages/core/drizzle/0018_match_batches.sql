CREATE TABLE "match_batch_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"job_listing_id" uuid NOT NULL,
	"usage_id" uuid NOT NULL,
	"question_hash" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"anthropic_id" text,
	"sent_at" timestamp with time zone NOT NULL,
	"fell_back_at" timestamp with time zone,
	"collected_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "is_right_away" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "match_batch_items" ADD CONSTRAINT "match_batch_items_batch_id_match_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."match_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_batch_items" ADD CONSTRAINT "match_batch_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_batch_items" ADD CONSTRAINT "match_batch_items_job_listing_id_job_listings_id_fk" FOREIGN KEY ("job_listing_id") REFERENCES "public"."job_listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_batch_items" ADD CONSTRAINT "match_batch_items_usage_id_ai_usage_id_fk" FOREIGN KEY ("usage_id") REFERENCES "public"."ai_usage"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_batches" ADD CONSTRAINT "match_batches_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "match_batch_items_batch_id_idx" ON "match_batch_items" USING btree ("batch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "match_batch_items_pending_unique" ON "match_batch_items" USING btree ("user_id","job_listing_id") WHERE "match_batch_items"."status" = 'pending';