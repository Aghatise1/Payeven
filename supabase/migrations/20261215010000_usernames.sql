ALTER TABLE payeven_private.users ADD COLUMN IF NOT EXISTS username TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS payeven_usernames ON payeven_private.users(username);
