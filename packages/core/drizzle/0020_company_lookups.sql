ALTER TABLE "users" ADD COLUMN "company_lookups" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "company_lookups_since" timestamp with time zone;