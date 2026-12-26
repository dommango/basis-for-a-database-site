-- A mark is of the exact clip that was heard: the day, its take and the second its clip started at (server/game/jam-marks.js).
-- A mark saved before this has no start. One made once #16 to #31 had starts of their own (the site has served them since
-- 2026-12-26T00:52:25Z) is given its day's here. Any earlier one was of a clip that started where the game's own rules put it,
-- which takes the archive to work out, so jam-preview.js fills it in the first time its day is shown. No mark is deleted.
--
-- Idempotent and applied on every boot by server/db.js: a start once written is never changed.
ALTER TABLE game_jam_marks ADD COLUMN IF NOT EXISTS start_secs integer CHECK (start_secs >= 0);

UPDATE game_jam_marks AS m SET start_secs = s.secs
  FROM (VALUES (16, 587), (17, 797), (18, 557), (19, 561), (20, 664), (21, 1056), (22, 1141), (23, 745),
               (24, 1037), (25, 323), (26, 818), (27, 758), (28, 831), (29, 933), (30, 269), (31, 513)) AS s (day, secs)
  WHERE m.start_secs IS NULL AND m.day = s.day AND m.marked_at >= '2026-12-26T00:52:25Z';

ALTER TABLE game_jam_marks DROP CONSTRAINT IF EXISTS game_jam_marks_pkey;
CREATE UNIQUE INDEX IF NOT EXISTS game_jam_marks_clip ON game_jam_marks (day, take, start_secs);
