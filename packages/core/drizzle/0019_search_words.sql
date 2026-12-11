-- Every word a Job Listing says, for job_listings_words_idx (core's listing-words.ts). A word is letters and
-- digits with any + or # after them. Words are cut, and very long descriptions too, because an index
-- can't hold them.
CREATE FUNCTION job_listing_words(title text, company_name text, description text) RETURNS tsvector
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  SELECT array_to_tsvector(array(
    SELECT DISTINCT left(word[1], 200)
    FROM regexp_matches(
      lower(coalesce(title, '') || ' | ' || coalesce(company_name, '') || ' | ' || left(coalesce(description, ''), 200000)),
      '[[:alnum:]]+[+#]*', 'g'
    ) AS word
  ))
$$;--> statement-breakpoint
ALTER TABLE "job_listings" ADD COLUMN "description_hash" text GENERATED ALWAYS AS (md5("job_listings"."description")) STORED;--> statement-breakpoint
CREATE INDEX "job_listings_words_idx" ON "job_listings" USING gin (job_listing_words("title", "company_name", "description")) WITH (fastupdate=false);--> statement-breakpoint
-- Postgres would work out every Job Listing's words for these, and job_listings_saying doesn't use them.
ALTER INDEX job_listings_words_idx ALTER COLUMN 1 SET STATISTICS 0;--> statement-breakpoint
-- The Job Listings that fit a query of words. Always from the index: for a common word Postgres would
-- rather work out every Job Listing's words again, which takes many seconds.
CREATE FUNCTION job_listings_saying(query tsquery) RETURNS SETOF uuid
LANGUAGE sql STABLE
SET enable_seqscan = off
AS $$
  SELECT id FROM job_listings WHERE job_listing_words(title, company_name, description) @@ query
$$;
