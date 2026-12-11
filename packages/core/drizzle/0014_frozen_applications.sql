ALTER TABLE "applications" ADD COLUMN "frozen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "frozen_job_listing" jsonb;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "frozen_match" jsonb;--> statement-breakpoint
-- Written by hand: freezes the Applications already past Saved, as their Job Listings and Matches now are.
UPDATE "applications" SET
  "frozen_at" = now(),
  "frozen_job_listing" = (
    SELECT jsonb_build_object(
      'title', l."title",
      'companyName', l."company_name",
      'locationText', l."location_text",
      'workMode', l."work_mode",
      'salaryText', l."salary_text",
      'description', CASE WHEN own."is_full" THEN l."description" ELSE coalesce(p."description", l."description") END,
      'descriptionPasted', NOT own."is_full" AND p."description" IS NOT NULL,
      'url', (
        SELECT s."url" FROM "job_listing_sources" s WHERE s."job_listing_id" = l."id"
        ORDER BY s."closed_at" IS NOT NULL, s."first_seen_at" LIMIT 1))
    FROM "job_listings" l
    CROSS JOIN LATERAL (SELECT coalesce(length(regexp_replace(l."description", '^\s+|\s+$', '', 'g')) >= 200, false) AS "is_full") own
    LEFT JOIN "pasted_descriptions" p ON p."job_listing_id" = l."id" AND p."user_id" = "applications"."user_id"
    WHERE l."id" = "applications"."job_listing_id"),
  "frozen_match" = (
    SELECT jsonb_build_object(
      'label', m."label",
      'isLoose', m."is_loose",
      'hasConflict', m."has_conflict",
      'scoredBeforeProfileChange', m."scored_before_profile_change",
      'fromDeletedResume', m."from_deleted_resume",
      'checklist', m."checklist")
    FROM "matches" m
    WHERE m."user_id" = "applications"."user_id" AND m."job_listing_id" = "applications"."job_listing_id")
WHERE "stage" <> 'saved';
