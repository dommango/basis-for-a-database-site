-- Each night's confirmed setlist and Tonight's Five entries (server/game/). A night's setlist
-- is entered at /admin/game from discobiscuits.net and can be corrected in place; `text` keeps
-- it as pasted. A Tonight's Five entry is one device's five songs for one night, changed in
-- place until that night starts; as on game_cards, a player is a public name plus the SHA-256
-- hash of a key their device keeps.
--
-- Idempotent (IF NOT EXISTS throughout) and applied on every boot by server/db.js.
CREATE TABLE IF NOT EXISTS game_nights (
  run text NOT NULL,
  night text NOT NULL CHECK (night ~ '^\d{4}-\d{2}-\d{2}$'),
  text text NOT NULL,
  sets jsonb NOT NULL CHECK (jsonb_typeof(sets) = 'array'),
  encore jsonb NOT NULL CHECK (jsonb_typeof(encore) = 'array'),
  segues integer NOT NULL CHECK (segues >= 0),
  source text NOT NULL DEFAULT '',
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run, night)
);

CREATE TABLE IF NOT EXISTS game_fives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run text NOT NULL,
  night text NOT NULL CHECK (night ~ '^\d{4}-\d{2}-\d{2}$'),
  key_hash text NOT NULL CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  name text NOT NULL,
  picks jsonb NOT NULL CHECK (jsonb_typeof(picks) = 'array'),
  opener text NOT NULL DEFAULT '',
  encore text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run, night, key_hash)
);

-- A name belongs to one device per night, whatever its case (the store also keeps it to one
-- device across the whole run, cards included).
CREATE UNIQUE INDEX IF NOT EXISTS idx_game_fives_run_night_name ON game_fives (run, night, lower(name));
