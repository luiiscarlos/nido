-- Designs of signature the person made, with holes `{{like this}}` that the window fills in.
-- `html` is already clean. They belong to an account, like the signatures.
CREATE TABLE signature_templates (
    id      INTEGER PRIMARY KEY,
    account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    name    TEXT NOT NULL,
    html    TEXT NOT NULL
);
CREATE INDEX signature_templates_by_account ON signature_templates (account);
