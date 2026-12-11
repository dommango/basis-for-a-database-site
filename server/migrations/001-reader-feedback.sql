-- Notes readers send from the page's feedback sheet (server/feedback/route.js), and
-- where each one stands in triage (/admin/feedback). The site has no accounts: a row
-- holds what the reader typed plus the page context the form collected.
--
-- Named reader_feedback, not feedback: this database may still hold the `feedback`
-- table an earlier, since-removed feedback path created, with different columns.
--
-- Idempotent (IF NOT EXISTS throughout) and applied on every boot by server/db.js.
CREATE TABLE IF NOT EXISTS reader_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (type IN ('idea', 'broken', 'data', 'hi')),
  text text NOT NULL,
  name text,
  email text,
  context text,
  page_url text,
  user_agent text,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'seen', 'done', 'spam')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reader_feedback_created_at ON reader_feedback (created_at DESC);
