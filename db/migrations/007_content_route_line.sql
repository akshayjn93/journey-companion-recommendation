-- A "road story" is about a road, not one spot. It carries the line of the
-- road (or of the stretch it describes), and is told whenever the traveller is
-- on that line. The column is optional: every other story leaves it empty.
-- Safe to run more than once, and safe to run before the matching server code
-- is deployed (older code simply ignores the column).
ALTER TABLE content ADD COLUMN IF NOT EXISTS route_line geometry(LineString, 4326);
CREATE INDEX IF NOT EXISTS content_route_line_idx ON content USING GIST(route_line);
