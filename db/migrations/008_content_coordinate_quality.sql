-- How sure we are of a story's pin: 'exact' (the shop, gate or site itself) or
-- 'approximate' (a market, lane or town centre near it). Empty means not
-- known yet. The app uses it to decide whether to offer "Take me there".
-- Safe to run more than once, and safe to run before the matching server code
-- is deployed (older code simply ignores the column).
ALTER TABLE content ADD COLUMN IF NOT EXISTS coordinate_quality TEXT
  CHECK (coordinate_quality IS NULL OR coordinate_quality IN ('exact', 'approximate'));
