CREATE TABLE "remote_sources" (
	"provider" text PRIMARY KEY NOT NULL,
	"last_fetched_at" timestamp with time zone,
	"rechecked_at" timestamp with time zone
);
