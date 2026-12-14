-- A quote that couldn't be verified now has its verdict stored as unknown, as it was always read, so
-- readers take each stored verdict as final. Matches and the copies frozen with Applications.
UPDATE "matches" SET "checklist" = jsonb_set("checklist", '{requirements}', (
  SELECT coalesce(jsonb_agg(CASE WHEN (r->>'verified')::boolean THEN r ELSE jsonb_set(r, '{verdict}', '"unknown"') END ORDER BY i), '[]'::jsonb)
  FROM jsonb_array_elements("checklist"->'requirements') WITH ORDINALITY AS e(r, i)
))
WHERE jsonb_path_exists("checklist", '$.requirements[*] ? (@.verified == false && @.verdict != "unknown")');--> statement-breakpoint
UPDATE "applications" SET "frozen_match" = jsonb_set("frozen_match", '{checklist,requirements}', (
  SELECT coalesce(jsonb_agg(CASE WHEN (r->>'verified')::boolean THEN r ELSE jsonb_set(r, '{verdict}', '"unknown"') END ORDER BY i), '[]'::jsonb)
  FROM jsonb_array_elements("frozen_match"->'checklist'->'requirements') WITH ORDINALITY AS e(r, i)
))
WHERE jsonb_path_exists("frozen_match", '$.checklist.requirements[*] ? (@.verified == false && @.verdict != "unknown")');
