ALTER TABLE users
    ADD COLUMN session_hash text UNIQUE,
    ADD COLUMN session_expires_at timestamptz,
    ADD CONSTRAINT users_session_complete CHECK (
        (session_hash IS NULL) = (session_expires_at IS NULL)
    );
