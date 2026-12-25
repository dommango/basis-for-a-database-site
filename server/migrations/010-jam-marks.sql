-- What the admin made of each Call the Jam day to come, heard at /admin/game/jams/upcoming (server/game/jam-preview.js):
-- fine, too easy or too hard, and a note. A mark is of a day and the take it had then (`take`, an opaque id worked out in
-- server/game/jam-marks.js, never the song or the night), so if the day's draw changes the mark is seen to be another jam's.
-- It is sent to no public page.
--
-- Idempotent (IF NOT EXISTS) and applied on every boot by server/db.js.
CREATE TABLE IF NOT EXISTS game_jam_marks (
  day integer NOT NULL,
  take text NOT NULL CHECK (take ~ '^[0-9a-f]{16}$'),
  verdict text NOT NULL DEFAULT '' CHECK (verdict IN ('', 'fine', 'too-easy', 'too-hard')),
  note text NOT NULL DEFAULT '',
  marked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, take)
);
