ALTER TABLE "profiles" ALTER COLUMN "job_types" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "employment_types" text[] DEFAULT '{"full_time"}' NOT NULL;--> statement-breakpoint
-- Hand-added: carry each Profile's choices over from the column being replaced.
UPDATE "profiles" SET "employment_types" = "job_types" WHERE "job_types" IS NOT NULL;
