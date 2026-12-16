CREATE TABLE accounts (
    id       TEXT PRIMARY KEY,
    email    TEXT NOT NULL,
    provider TEXT NOT NULL
);

CREATE TABLE mailboxes (
    account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    id      TEXT NOT NULL,
    name    TEXT NOT NULL,
    role    TEXT,
    PRIMARY KEY (account, id)
);

CREATE TABLE messages (
    account    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    id         TEXT NOT NULL,
    message_id TEXT,
    refs       TEXT NOT NULL, -- JSON: list of Message-IDs
    subject    TEXT,
    sender     TEXT,          -- JSON: [name, email]
    to_list    TEXT NOT NULL, -- JSON: list of [name, email]
    cc_list    TEXT NOT NULL,
    date       INTEGER,
    seen       INTEGER NOT NULL,
    answered   INTEGER NOT NULL,
    flagged    INTEGER NOT NULL,
    draft      INTEGER NOT NULL,
    PRIMARY KEY (account, id)
);

-- A message can be in several mailboxes (Gmail labels). `mailbox` is not a foreign key:
-- the message can arrive before the mailbox list.
CREATE TABLE message_mailboxes (
    account TEXT NOT NULL,
    message TEXT NOT NULL,
    mailbox TEXT NOT NULL,
    PRIMARY KEY (account, message, mailbox),
    FOREIGN KEY (account, message) REFERENCES messages(account, id) ON DELETE CASCADE
);
CREATE INDEX message_mailboxes_by_mailbox ON message_mailboxes (account, mailbox);

CREATE TABLE sync_state (
    account TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    cursor  TEXT NOT NULL
);
