CREATE TABLE IF NOT EXISTS payeven_private.bob_threads (
  vault_id text NOT NULL REFERENCES payeven_private.vaults(id) ON DELETE CASCADE,
  thread_id text NOT NULL,
  messages_json text NOT NULL,
  revision integer NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (vault_id, thread_id)
);
REVOKE ALL ON payeven_private.bob_threads FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON payeven_private.bob_threads TO payeven_render_api;
CREATE INDEX IF NOT EXISTS bob_threads_recent ON payeven_private.bob_threads(vault_id, updated_at DESC);
