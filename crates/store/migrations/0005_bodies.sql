-- Message size (to decide what to prefetch), stored bodies and attachment lists.
ALTER TABLE messages ADD COLUMN size INTEGER;

-- `text` and `html` are shown as they came (untrusted); `indexed` is plain text for search.
CREATE TABLE bodies (
    account TEXT NOT NULL,
    id      TEXT NOT NULL,
    text    TEXT,
    html    TEXT,
    indexed TEXT NOT NULL,
    PRIMARY KEY (account, id),
    FOREIGN KEY (account, id) REFERENCES messages(account, id) ON DELETE CASCADE
);

-- Attachment list without contents: those are fetched when the person asks for them.
CREATE TABLE attachments (
    account      TEXT NOT NULL,
    message      TEXT NOT NULL,
    position     INTEGER NOT NULL,
    filename     TEXT,
    content_type TEXT NOT NULL,
    size         INTEGER NOT NULL,
    PRIMARY KEY (account, message, position),
    FOREIGN KEY (account, message) REFERENCES messages(account, id) ON DELETE CASCADE
);

-- The search index gains the body. FTS5 tables cannot add a column, so it is rebuilt.
DROP TRIGGER message_search_cleanup;
DROP TABLE message_search;
CREATE VIRTUAL TABLE message_search USING fts5(
    account UNINDEXED, id UNINDEXED, subject, sender, recipients, body,
    tokenize = 'unicode61 remove_diacritics 2'
);
INSERT INTO message_search (account, id, subject, sender, recipients, body)
SELECT account, id, coalesce(subject, ''),
    coalesce(json_extract(sender, '$[0]'), '') || ' ' || coalesce(json_extract(sender, '$[1]'), ''),
    coalesce((SELECT group_concat(coalesce(json_extract(value, '$[0]'), '') || ' ' || json_extract(value, '$[1]'), ' ')
              FROM (SELECT value FROM json_each(to_list) UNION ALL SELECT value FROM json_each(cc_list))), ''),
    ''
FROM messages;
CREATE TRIGGER message_search_cleanup AFTER DELETE ON messages BEGIN
    DELETE FROM message_search WHERE account = old.account AND id = old.id;
END;

-- Existing rows have no size. Forgetting the cursors makes the next sync download everything
-- again, which fills it in.
DELETE FROM sync_state;
