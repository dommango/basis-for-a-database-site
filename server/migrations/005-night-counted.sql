-- A night's setlist as the run after it counts it toward its prices: { sets, encore }, written with each confirm
-- until that run opens and left alone after, so no later correction moves a price fans have picked at
-- (server/game/nights.js, confirmNight). Null for a night no run counts.
--
-- Idempotent (IF NOT EXISTS) and applied on every boot by server/db.js.
ALTER TABLE game_nights ADD COLUMN IF NOT EXISTS counted jsonb;
