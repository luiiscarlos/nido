-- Pinned conversations. `thread` is the conversation key (`COALESCE(thread_id, id)`); a row whose
-- conversation no longer exists is harmless, and deleting the account deletes its rows.
CREATE TABLE pinned_threads (
    account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    thread  TEXT NOT NULL,
    PRIMARY KEY (account, thread)
);

-- Local preferences of the person (order and visibility of mailboxes...). Never secrets.
CREATE TABLE preferences (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
