-- Conversations the person put a flag on. It is not the star, which is `messages.flagged`. `thread`
-- as in `pinned_threads`.
CREATE TABLE flagged_threads (
    account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    thread  TEXT NOT NULL,
    PRIMARY KEY (account, thread)
);
