CREATE TYPE "public"."resume_parse_status" AS ENUM('not_parsed', 'parsed', 'failed');--> statement-breakpoint
ALTER TABLE "resumes" ADD COLUMN "parse_status" "resume_parse_status" DEFAULT 'not_parsed' NOT NULL;--> statement-breakpoint
ALTER TABLE "resumes" ADD COLUMN "parse" jsonb;