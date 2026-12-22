-- When a night's setlist was first confirmed, kept through later corrections (confirmed_at moves with each).
-- A run's prices count the run before it only as far as its setlists were in when it opened
-- (server/game/nights.js, priorNights).
--
-- Idempotent (IF NOT EXISTS) and applied on every boot by server/db.js.
ALTER TABLE game_nights ADD COLUMN IF NOT EXISTS first_at timestamptz NOT NULL DEFAULT now();
