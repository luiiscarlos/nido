-- Mail waiting to be sent. Rows go away once sent, and with the account.
CREATE TABLE outbox (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    -- Everything but the attachments, as JSON.
    message TEXT NOT NULL,
    draft   TEXT,
    tried   INTEGER NOT NULL DEFAULT 0,
    held    TEXT
);

CREATE TABLE outbox_files (
    item         INTEGER NOT NULL REFERENCES outbox(id) ON DELETE CASCADE,
    position     INTEGER NOT NULL,
    filename     TEXT NOT NULL,
    content_type TEXT NOT NULL,
    data         BLOB NOT NULL,
    PRIMARY KEY (item, position)
);
