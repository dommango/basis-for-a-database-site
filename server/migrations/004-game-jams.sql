-- Name That Jam's daily board (server/game/jam-route.js): one row per device per day, its points worked
-- out by the server. As on game_cards, a player is a public name plus the SHA-256 hash of a key their
-- device keeps. `day` is the puzzle number, `secs` the length the jam was named at (0 when it was not).
-- The song names a player tried are not kept.
--
-- Idempotent (IF NOT EXISTS throughout) and applied on every boot by server/db.js.
CREATE TABLE IF NOT EXISTS game_jams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  day integer NOT NULL,
  key_hash text NOT NULL CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  name text NOT NULL,
  secs integer NOT NULL CHECK (secs >= 0),
  points integer NOT NULL CHECK (points >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (day, key_hash)
);

-- A name belongs to one device on a day's board, whatever its case.
CREATE UNIQUE INDEX IF NOT EXISTS idx_game_jams_day_name ON game_jams (day, lower(name));
