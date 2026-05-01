ALTER TABLE "transcripts" ADD COLUMN "search_vector" tsvector GENERATED ALWAYS AS (to_tsvector('english', "raw_text")) STORED;
CREATE INDEX "idx_transcripts_search" ON "transcripts" USING GIN ("search_vector");

ALTER TABLE "meeting_notes" ADD COLUMN "search_vector" tsvector GENERATED ALWAYS AS (to_tsvector('english', "summary")) STORED;
CREATE INDEX "idx_meeting_notes_search" ON "meeting_notes" USING GIN ("search_vector");
