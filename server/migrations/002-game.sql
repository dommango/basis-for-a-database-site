-- Sixer Card entries (server/game/route.js). The site has no accounts: a player is a
-- public name plus a random key kept on their own device, stored here only as its
-- SHA-256 hash. One card per device per run, changed in place until the lock.
--
-- Idempotent (IF NOT EXISTS throughout) and applied on every boot by server/db.js.
CREATE TABLE IF NOT EXISTS game_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run text NOT NULL,
  key_hash text NOT NULL CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  name text NOT NULL,
  picks jsonb NOT NULL CHECK (jsonb_typeof(picks) = 'array'),
  opener text NOT NULL,
  closer text NOT NULL,
  segues integer NOT NULL CHECK (segues >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run, key_hash)
);

-- A name belongs to one card per run, whatever its case.
CREATE UNIQUE INDEX IF NOT EXISTS idx_game_cards_run_name ON game_cards (run, lower(name));
