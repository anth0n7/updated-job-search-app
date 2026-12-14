ALTER TABLE "matches" ADD COLUMN "first_scored_at" timestamp with time zone;--> statement-breakpoint
UPDATE "matches" SET "first_scored_at" = "scored_at";--> statement-breakpoint
ALTER TABLE "matches" ALTER COLUMN "first_scored_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "matches" ALTER COLUMN "first_scored_at" SET NOT NULL;
