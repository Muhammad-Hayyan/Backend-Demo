-- The demo's one table. org_id is the template's organization (tenant) ID, taken from
-- the signed-in user, so each organization only ever sees its own items.
CREATE TABLE IF NOT EXISTS items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id text NOT NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS items_org_idx ON items (org_id, created_at DESC);
