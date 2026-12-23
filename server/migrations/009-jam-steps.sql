-- How far games of Call the Jam get (server/game/jam-route.js): for each day, how many times each step of the game was
-- reached, shown at /admin/game/jams. A row is a day, a step and a number, and that is all there is: no key, no
-- address, no time, and no row per visit, so nothing here says who reached a step or ties one step to another.
--
-- Idempotent (IF NOT EXISTS) and applied on every boot by server/db.js.
CREATE TABLE IF NOT EXISTS game_jam_steps (
  day integer NOT NULL,
  step text NOT NULL,
  reached integer NOT NULL DEFAULT 0 CHECK (reached >= 0),
  PRIMARY KEY (day, step)
);
