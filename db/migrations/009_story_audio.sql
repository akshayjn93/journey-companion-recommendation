-- Recorded audio for each story and language (made with a neural voice).
-- audio_text_hash is a fingerprint of the exact text and voice the audio was
-- made from. When a story's text changes, the hash no longer matches, so the
-- audio script knows to make that one again.
-- Safe to run more than once, and safe to run before the matching server code
-- is deployed (older code simply ignores the columns).
ALTER TABLE content_translations ADD COLUMN IF NOT EXISTS audio_url TEXT;
ALTER TABLE content_translations ADD COLUMN IF NOT EXISTS audio_voice TEXT;
ALTER TABLE content_translations ADD COLUMN IF NOT EXISTS audio_text_hash TEXT;
ALTER TABLE content_translations ADD COLUMN IF NOT EXISTS audio_seconds INTEGER;
