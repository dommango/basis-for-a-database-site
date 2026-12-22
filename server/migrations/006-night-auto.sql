-- Whether a night's setlist was confirmed by the server itself (server/game/auto.js). One confirmed by a person
-- is false, and the server never writes over it.
--
-- Idempotent (IF NOT EXISTS) and applied on every boot by server/db.js.
ALTER TABLE game_nights ADD COLUMN IF NOT EXISTS auto boolean NOT NULL DEFAULT false;
