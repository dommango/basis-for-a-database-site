-- What /admin/game/jams (server/game/jam-admin.js) keeps for Name That Jam. The boards' own queries
-- (server/game/store-pg.js) read removed_at and game_jam_hidden_names too. It only adds: every column that was
-- there before is left as it was, so a server from before this file runs on unchanged beside it.
--
-- A score taken off the boards stays in game_jams with the time it was removed; restoring it clears that.
-- A player whose name is hidden keeps every game and point: the boards show a stand-in for the name.
-- A day's flag and note are the admin's own and are sent to no public page.
--
-- Idempotent (IF NOT EXISTS throughout) and applied on every boot by server/db.js.
ALTER TABLE game_jams ADD COLUMN IF NOT EXISTS removed_at timestamptz;

CREATE TABLE IF NOT EXISTS game_jam_hidden_names (
  key_hash text PRIMARY KEY CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  hidden_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS game_jam_days (
  day integer PRIMARY KEY,
  flagged boolean NOT NULL DEFAULT false,
  note text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Every change made there, only ever added to: what was done, by whom and when, with the score as it stood or the
-- note as it was left. There is one admin token, so `actor` is 'admin' until there are more.
CREATE TABLE IF NOT EXISTS game_jam_admin_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor text NOT NULL DEFAULT 'admin',
  action text NOT NULL,
  day integer NOT NULL,
  key_hash text,
  name text,
  detail jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_game_jam_admin_log_day ON game_jam_admin_log (day, id);
