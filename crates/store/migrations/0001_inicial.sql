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
    refs       TEXT NOT NULL, -- JSON: lista de Message-ID
    subject    TEXT,
    sender     TEXT,          -- JSON: [nombre, correo]
    to_list    TEXT NOT NULL, -- JSON: lista de [nombre, correo]
    cc_list    TEXT NOT NULL,
    date       INTEGER,
    seen       INTEGER NOT NULL,
    answered   INTEGER NOT NULL,
    flagged    INTEGER NOT NULL,
    draft      INTEGER NOT NULL,
    PRIMARY KEY (account, id)
);

-- Un mensaje puede estar en varios buzones (etiquetas de Gmail). `mailbox` no es clave
-- foránea: el mensaje puede llegar antes que la lista de buzones.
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
