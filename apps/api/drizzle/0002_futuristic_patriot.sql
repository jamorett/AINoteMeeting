CREATE TYPE "public"."plan_tier" AS ENUM('free', 'pro');--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "plan_tier" "plan_tier" DEFAULT 'free' NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "revenuecat_app_user_id" varchar(255);--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "share_token" varchar(128);--> statement-breakpoint
ALTER TABLE "meeting_notes" ADD COLUMN "search_vector" "tsvector" GENERATED ALWAYS AS (to_tsvector('english', "summary")) STORED;--> statement-breakpoint
ALTER TABLE "speakers" ADD COLUMN "is_verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "transcripts" ADD COLUMN "search_vector" "tsvector" GENERATED ALWAYS AS (to_tsvector('english', "raw_text")) STORED;--> statement-breakpoint
CREATE INDEX "idx_meeting_notes_search" ON "meeting_notes" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "idx_transcripts_search" ON "transcripts" USING gin ("search_vector");--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_share_token_unique" UNIQUE("share_token");