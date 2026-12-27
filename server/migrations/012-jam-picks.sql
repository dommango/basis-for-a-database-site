-- Where the admin wants a Call the Jam day's clip to start, picked by ear at /admin/game/jams/upcoming (server/game/jam-preview.js),
-- or that they want another jam for the day. Like a mark, a pick is of a day and the take it had then (`take`, the opaque id of
-- server/game/jam-marks.js), and the start is part of it: seconds into that take. One a day and take, the last one made; one taken
-- off has neither. Nothing here changes what the game plays, and it is sent to no public page.
--
-- Idempotent (IF NOT EXISTS) and applied on every boot by server/db.js.
CREATE TABLE IF NOT EXISTS game_jam_picks (
  day integer NOT NULL,
  take text NOT NULL CHECK (take ~ '^[0-9a-f]{16}$'),
  start_secs integer CHECK (start_secs >= 0),
  other_jam boolean NOT NULL DEFAULT false,
  picked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, take),
  CHECK (start_secs IS NULL OR NOT other_jam)
);
