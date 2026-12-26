-- Photos of the contacts of an account, by address in lower case. Only while the person wants them:
-- they are deleted when the option is turned off. `url`: where it came from, to know if it changed.
CREATE TABLE contact_photos (
    account    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    email      TEXT NOT NULL,
    url        TEXT NOT NULL,
    image_type TEXT NOT NULL,
    image      BLOB NOT NULL,
    PRIMARY KEY (account, email)
);
