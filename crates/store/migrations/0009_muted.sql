-- Muted conversations: their new messages leave the inbox on the next sync. `thread` as in
-- `pinned_threads`.
CREATE TABLE muted_threads (
    account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    thread  TEXT NOT NULL,
    -- Date of the last message dealt with. One the person brings back to the inbox stays there.
    settled INTEGER NOT NULL,
    PRIMARY KEY (account, thread)
);
