-- Name That Jam's night, from the day the rules score one (server/game/jam-route.js): `night` is whether the
-- player picked the night the take was taped on, worked out by the server from the show key they sent, and
-- `revealed` whether they asked for the year of it, which costs nothing and is shown nowhere yet. The key they
-- picked is not kept, only whether it was the one. `points` on those days is the whole score out of ten, the song's
-- and the night's together; on days before them it is the song's alone, as it always was.
--
-- Idempotent (IF NOT EXISTS) and applied on every boot by server/db.js.
ALTER TABLE game_jams ADD COLUMN IF NOT EXISTS night boolean NOT NULL DEFAULT false;
ALTER TABLE game_jams ADD COLUMN IF NOT EXISTS revealed boolean NOT NULL DEFAULT false;
