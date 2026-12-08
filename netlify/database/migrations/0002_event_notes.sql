-- Per-event notes about how this particular page was read (for example "the page was cut off at the size limit").
-- They belong to the event, not to the shared content-hash cache, so they get their own column.
ALTER TABLE hackathons ADD COLUMN notes JSONB NOT NULL DEFAULT '[]'::jsonb;
