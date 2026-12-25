-- Signatures the person writes, several per account. `html` is already clean. At most one per
-- account is the default.
CREATE TABLE signatures (
    id         INTEGER PRIMARY KEY,
    account    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    html       TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX signatures_by_account ON signatures (account);
CREATE UNIQUE INDEX signatures_one_default ON signatures (account) WHERE is_default = 1;
