CREATE TABLE "hidden_companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"company_name" text NOT NULL,
	"normalized_company_name" text GENERATED ALWAYS AS (coalesce(nullif(regexp_replace(btrim(regexp_replace(replace(regexp_replace(lower(normalize("hidden_companies"."company_name"::text, NFKD)), '[\u0300-\u036f.''’]', '', 'g'), '&', ' and '), '[[:space:][:punct:]]+', ' ', 'g')), '( (inc|incorporated|llc|ltd|limited|corp|corporation|co|company|plc|llp|lp|gmbh))+$', ''), ''), lower(btrim("hidden_companies"."company_name"::text)))) STORED NOT NULL,
	"hidden_at" timestamp with time zone NOT NULL,
	CONSTRAINT "hidden_companies_user_company_unique" UNIQUE("user_id","normalized_company_name")
);
--> statement-breakpoint
CREATE TABLE "hidden_job_listings" (
	"user_id" text NOT NULL,
	"job_listing_id" uuid NOT NULL,
	"hidden_at" timestamp with time zone NOT NULL,
	CONSTRAINT "hidden_job_listings_user_id_job_listing_id_pk" PRIMARY KEY("user_id","job_listing_id")
);
--> statement-breakpoint
ALTER TABLE "job_listings" ADD COLUMN "normalized_company_name" text GENERATED ALWAYS AS (coalesce(nullif(regexp_replace(btrim(regexp_replace(replace(regexp_replace(lower(normalize("job_listings"."company_name"::text, NFKD)), '[\u0300-\u036f.''’]', '', 'g'), '&', ' and '), '[[:space:][:punct:]]+', ' ', 'g')), '( (inc|incorporated|llc|ltd|limited|corp|corporation|co|company|plc|llp|lp|gmbh))+$', ''), ''), lower(btrim("job_listings"."company_name"::text)))) STORED NOT NULL;--> statement-breakpoint
ALTER TABLE "hidden_companies" ADD CONSTRAINT "hidden_companies_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hidden_job_listings" ADD CONSTRAINT "hidden_job_listings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hidden_job_listings" ADD CONSTRAINT "hidden_job_listings_job_listing_id_job_listings_id_fk" FOREIGN KEY ("job_listing_id") REFERENCES "public"."job_listings"("id") ON DELETE cascade ON UPDATE no action;